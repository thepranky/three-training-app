// What the Claude connector's tools do (brief, "AI via MCP connector"), as plain code on top of
// the app's own rules, so "edits from the app and edits through the Claude connector follow the
// same rules". scripts/build-connector.mjs bundles this for the edge function in
// supabase/functions/mcp, which adds sign-in and checks the arguments' shapes.
import { backendSource, patchToRow, type DataSource, type PlanSnapshot } from '../data/source';
import type { ActivityType, IsoDate, MonthlyGoal, Session, SessionStatus, SessionType, SportBucket, Step } from '../data/types';
import { TEST_NAME, TYPES_BY_SPORT, changeCheck, chooseWhat, draftFrom, patchFor, presetsFor, withLabel, type Draft } from '../lib/change';
import { addDays, daysBetween, formatDayShort, formatMonthYear, lastOfMonth, mondayOf, weekdayLong } from '../lib/dates';
import { formatGoalValue, formatRaceTime } from '../lib/format';
import { phaseOn, sessionMinutes } from '../lib/plan';
import { mostToGain } from '../lib/predictor';
import { workoutTitle } from '../lib/log';
import { checkWeek, isHard, tallyWeek, weekTargets, type SessionPatch } from '../lib/rules';
import { formatPace } from '../lib/workouts';
import { loadPreferencesFile, type PreferencesFile } from '../data/preferences';
import { updatePreferences, type Preferences, type PreferencesUpdate } from '../lib/preferences';
import { SEASON, goalMonth, peakHoursText } from '../lib/season';

export { backendSource };

/** Saves as Claude, through the database functions that log each change for undo. */
export interface ConnectorStore {
  saveSession(id: string | null, values: Record<string, unknown>, summary: string): Promise<{ id: string }>;
  deleteSession(id: string, summary: string): Promise<void>;
  saveGoal(id: string | null, values: Record<string, unknown>, summary: string): Promise<{ id: string }>;
  savePreferences(body: Preferences, summary: string): Promise<void>;
}

export interface Context {
  source: DataSource;
  store: ConnectorStore;
  today: IsoDate;
}

/** Something Claude asked for that can't be done, in words it can act on. */
export class ToolError extends Error {}

/** The race is in London and so am I: "today" there, whatever the server's clock says. */
export function londonToday(now: Date): IsoDate {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

const MAX_DAYS = 123;

function checkRange(from: IsoDate, to: IsoDate) {
  for (const d of [from, to]) checkDate(d);
  if (to < from) throw new ToolError('`to` is before `from`.');
  if (daysBetween(from, to) > MAX_DAYS) throw new ToolError(`Ask for ${MAX_DAYS} days or fewer at a time.`);
}

function checkDate(d: IsoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || addDays(d, 0) !== d) {
    throw new ToolError(`"${d}" isn’t a date. Use YYYY-MM-DD.`);
  }
}

// ---------------------------------------------------------------- reading

function describeSession(s: Session, types: Record<string, ActivityType>) {
  const a = types[s.activityTypeId];
  return {
    id: s.id,
    date: s.date,
    weekday: weekdayLong(s.date),
    activity: a?.code ?? '',
    title: s.title,
    type: s.sessionType,
    status: s.status,
    minutes: Math.round(sessionMinutes(s, a)),
    hard: isHard(s, a),
    key: s.isAnchor,
    load: s.load,
    purpose: s.purpose,
    steps: s.steps ? { summary: s.steps.mainLabel, blocks: s.steps.blocks } : null,
    added_by: s.source === 'generated' ? 'plan' : s.source,
  };
}

const oneDecimal = (hours: Record<SportBucket, number>) =>
  Object.fromEntries(Object.entries(hours).map(([k, v]) => [k, Math.round(v * 10) / 10]));

function describeWeek(monday: IsoDate, snap: PlanSnapshot, today: IsoDate) {
  const phase = phaseOn(monday < today && addDays(monday, 6) >= today ? today : monday, snap.phases);
  const targets = weekTargets(monday, snap.original, snap.activityTypes, phase);
  const tally = tallyWeek(monday, snap.sessions, snap.workouts, snap.activityTypes, today);
  return {
    monday,
    phase: phase?.name ?? null,
    hours_target: oneDecimal(targets.hours),
    hours_done: oneDecimal(tally.done),
    hours_set_to_finish_on: oneDecimal(tally.projected),
    hard_sessions: { done: tally.hardDone, total: tally.hardTotal, cap: targets.hardCap },
    rest_days: tally.restDays,
    to_fix: weekNotes(monday, snap, today),
  };
}

/** The app's week check, as notes. `snap` needs the two weeks before for the missed-sport pattern. */
function weekNotes(monday: IsoDate, snap: PlanSnapshot, today: IsoDate): string[] {
  return checkWeek({
    monday,
    today,
    sessions: snap.sessions,
    original: snap.original,
    workouts: snap.workouts,
    activityTypes: snap.activityTypes,
    phase: phaseOn(monday, snap.phases) ?? phaseOn(addDays(monday, 6), snap.phases),
  }).map((s) => s.text);
}

function describeGoal(g: MonthlyGoal) {
  return {
    id: g.id,
    month: g.month.slice(0, 7),
    kind: g.kind,
    sport: g.sport,
    description: g.description,
    target: g.target,
    best_so_far: g.currentBest,
    reads_as: `${g.currentBest === null ? 'nothing yet' : formatGoalValue(g.kind, g.sport, g.currentBest)} of ${formatGoalValue(g.kind, g.sport, g.target)}`,
  };
}

function describePreferences({ preferences: p, learned }: PreferencesFile) {
  return {
    days: p.days,
    weekday_max_minutes: p.weekdayMaxMin,
    planned_hard_session: p.hardSession,
    length_percent: p.lengths,
    notes: p.notes,
    changes_made_to_the_plan_lately: learned,
  };
}

export async function getPlan({ source, today }: Context, { from, to }: { from: IsoDate; to: IsoDate }) {
  checkRange(from, to);
  // Whole weeks, and two before the first for the week check.
  const [snap, file] = await Promise.all([
    source.loadRange(addDays(mondayOf(from), -14), addDays(mondayOf(to), 6)),
    loadPreferencesFile(source, today),
  ]);
  const weeks: IsoDate[] = [];
  for (let m = mondayOf(from); m <= to; m = addDays(m, 7)) weeks.push(m);
  return {
    today,
    race: snap.race && {
      name: snap.race.name,
      date: snap.race.date,
      days_to_go: daysBetween(today, snap.race.date),
      swim_m: snap.race.distances.swimM,
      bike_km: snap.race.distances.bikeKm,
      run_km: snap.race.distances.runKm,
    },
    phases: snap.phases.map((p) => ({ name: p.name, start: p.start, end: p.end })),
    season: SEASON.map((b) => ({ name: b.name, start: b.start, end: b.end, phase: b.phase, biggest_week: peakHoursText(b), focus: b.focus })),
    training_preferences: describePreferences(file),
    monthly_goals: snap.goals.filter((g) => g.month >= goalMonth(from) && g.month <= goalMonth(to)).map(describeGoal),
    weeks: weeks.map((m) => describeWeek(m, snap, today)),
    sessions: snap.sessions.filter((s) => s.date >= from && s.date <= to).map((s) => describeSession(s, snap.activityTypes)),
    activities: Object.values(snap.activityTypes).map((a) => ({
      code: a.code,
      name: a.name,
      hard: a.isHard,
      ...(a.creditMinutes
        ? { class_counts_as_minutes: a.creditMinutes }
        : { session_types: a.code === 'REST' ? ['rest'] : a.sportBucket ? TYPES_BY_SPORT[a.sportBucket] : [] }),
    })),
  };
}

export async function getRecentTraining({ source, today }: Context, { from, to }: { from: IsoDate; to: IsoDate }) {
  checkRange(from, to);
  const snap = await source.loadRange(from, to);
  const skipped = snap.sessions.filter((s) => s.status === 'skipped');
  const missed = snap.sessions.filter((s) => s.status !== 'skipped' && s.status !== 'done' && s.sessionType !== 'rest' && s.date < today);
  const logs = await source.loadLogs(
    snap.workouts.map((w) => w.id),
    skipped.map((s) => s.id),
  );
  const byId = new Map(snap.sessions.map((s) => [s.id, s]));
  return {
    today,
    workouts: snap.workouts.map((w) => {
      const session = w.matchedSessionId ? byId.get(w.matchedSessionId) : undefined;
      const log = logs.find((l) => l.workoutId === w.id);
      return {
        date: w.date,
        title: workoutTitle(w, session),
        sport: w.sport,
        minutes: Math.round(w.durationMin),
        distance_km: w.distanceM ? Math.round(w.distanceM / 10) / 100 : null,
        pace: formatPace(w),
        average_heart_rate: w.avgHr,
        max_heart_rate: w.maxHr,
        completed_session_id: w.matchedSessionId,
        effort_out_of_10: log?.effort ?? null,
        note: log?.note || null,
      };
    }),
    skipped: skipped.map((s) => ({ id: s.id, date: s.date, title: s.title, because: logs.find((l) => l.sessionId === s.id)?.note || null })),
    missed: missed.map((s) => ({ id: s.id, date: s.date, title: s.title })),
  };
}

export async function getRecovery({ source, today }: Context, { from, to }: { from: IsoDate; to: IsoDate }) {
  checkRange(from, to);
  const { recovery } = await source.loadRange(from, to);
  return {
    today,
    days: recovery.map((r) => ({
      date: r.date,
      recovery_percent: r.recoveryPct,
      hrv_ms: r.hrvMs,
      resting_heart_rate: r.restingHr,
      sleep_minutes: r.sleepMin,
      strain_out_of_21: r.strain,
    })),
    ...(recovery.length ? {} : { note: 'No WHOOP data for these days. WHOOP may not be connected.' }),
  };
}

export async function getPrediction({ source, today }: Context) {
  const all = await source.loadPredictions();
  const latest = all[0];
  if (!latest) {
    return { today, prediction: null, note: 'No prediction yet. Each leg needs a recent workout or test, or an estimate in the app’s Progress screen.' };
  }
  // The last estimate of each day, newest first.
  const days = new Map<string, (typeof all)[number]>();
  for (const p of all) if (!days.has(p.timestamp.slice(0, 10))) days.set(p.timestamp.slice(0, 10), p);
  return {
    today,
    prediction: {
      finish: formatRaceTime(latest.totalMin),
      likely: `${formatRaceTime(latest.rangeMin[0])} to ${formatRaceTime(latest.rangeMin[1])}`,
      minutes: { swim: latest.legs.swimMin, t1: latest.legs.t1Min, bike: latest.legs.bikeMin, t2: latest.legs.t2Min, run: latest.legs.runMin },
      most_to_gain: mostToGain(latest),
      estimated_on: latest.timestamp.slice(0, 10),
    },
    history: [...days.entries()].slice(0, 60).map(([date, p]) => ({ date, finish: formatRaceTime(p.totalMin), minutes: Math.round(p.totalMin) })),
  };
}

// ---------------------------------------------------------------- changing

export interface SessionInput {
  id?: string;
  date?: IsoDate;
  activity?: string;
  session_type?: SessionType;
  minutes?: number;
  steps?: { part: Step['part']; minutes: number; effort: number }[];
  title?: string;
  purpose?: string;
  status?: Extract<SessionStatus, 'planned' | 'skipped'>;
}

/** The weeks around some dates, with the two before for the week check. */
function around(source: DataSource, dates: IsoDate[]): Promise<PlanSnapshot> {
  const sorted = [...dates].sort();
  return source.loadRange(addDays(mondayOf(sorted[0]), -14), addDays(mondayOf(sorted[sorted.length - 1]), 6));
}

async function findSession(source: DataSource, id: string): Promise<Session> {
  const found = /^[\w-]+$/.test(id) ? await source.loadSession(id).catch(() => null) : null;
  if (!found) throw new ToolError('There’s no session with that id. Use get_plan for the current ids.');
  if (found.session.status === 'done') throw new ToolError(`${found.session.title} on ${formatDayShort(found.session.date)} is already done, so it can’t be changed.`);
  return found.session;
}

const STEADY: SessionType[] = ['easy', 'endurance', 'long', 'technique', 'strength'];

/** Which session type an activity takes, or why the one asked for doesn't fit. */
function typeFor(a: ActivityType, asked: SessionType | undefined): SessionType {
  if (a.code === 'REST' || a.creditMinutes || !a.sportBucket) {
    const only: SessionType = a.creditMinutes ? 'class' : 'rest';
    if (asked && asked !== only) throw new ToolError(`${a.name} can only be a "${only}" session.`);
    return only;
  }
  const types = TYPES_BY_SPORT[a.sportBucket];
  if (asked && !types.includes(asked) && !(asked === 'brick' && a.sportBucket !== 'swim')) {
    throw new ToolError(`${a.name} sessions can be: ${types.join(', ')}.`);
  }
  return asked ?? (types.includes('easy') ? 'easy' : types[0]);
}

/** The brief's two firm limits, said out loud rather than blocked: the choice stays mine. */
function firmLimits(before: Session, after: Session, types: Record<string, ActivityType>): string[] {
  const was = types[before.activityTypeId];
  const is = types[after.activityTypeId];
  if (before.activityTypeId === after.activityTypeId) return [];
  if (was?.sportBucket === 'swim' && is?.sportBucket !== 'swim') return ['Nothing replaces swimming. This takes a swim out of the week, so plan another.'];
  if (was?.sportBucket === 'bike' && !was.creditMinutes && before.isAnchor && is?.creditMinutes?.bike) {
    return ['Spin doesn’t replace the long outdoor ride. Plan the ride for another day.'];
  }
  return [];
}

export async function upsertSession(ctx: Context, input: SessionInput) {
  const { source, store, today } = ctx;
  if (input.date) checkDate(input.date);
  const existing = input.id ? await findSession(source, input.id) : null;
  if (!existing && (!input.date || !input.activity)) throw new ToolError('A new session needs a date and an activity.');
  const date = input.date ?? (existing as Session).date;
  if (date < today && date !== existing?.date) throw new ToolError(`${formatDayShort(date)} has passed. Today is ${formatDayShort(today)}.`);
  if (!existing && input.status === 'skipped') throw new ToolError('A new session can’t start out skipped.');

  const snap = await around(source, existing ? [existing.date, date] : [date]);
  const types = snap.activityTypes;
  const all = Object.values(types);
  const rest = all.find((a) => a.code === 'REST');
  const activity = input.activity
    ? all.find((a) => [a.code, a.name].some((n) => n.toLowerCase() === input.activity?.trim().toLowerCase()))
    : types[(existing as Session).activityTypeId];
  if (!activity) throw new ToolError(`There’s no "${input.activity}" in the activity library. Use one of: ${all.map((a) => a.code).join(', ')}.`);

  // As in the app's Add activity: a new session is a change to an empty day.
  const base: Session = existing ?? {
    id: 'new',
    date,
    activityTypeId: rest?.id ?? '',
    sessionType: 'rest',
    title: 'Rest',
    purpose: '',
    steps: null,
    load: 0,
    isAnchor: false,
    status: 'planned',
    source: 'claude',
  };
  const sameActivity = !!existing && activity.id === existing.activityTypeId;
  const type = input.session_type || !sameActivity ? typeFor(activity, input.session_type) : base.sessionType;
  let draft: Draft = { ...chooseWhat(draftFrom(base), { key: '', label: '', activityTypeId: activity.id, sessionType: type }, base, types), date };

  if (input.steps?.length || input.minutes) {
    if (activity.creditMinutes) throw new ToolError(`${activity.name}’s length is set by its credit profile in the app.`);
    if (type === 'rest') throw new ToolError('A rest day has no length or steps.');
  }
  if (input.steps?.length) {
    draft.steps = withLabel(type, input.steps.map((b) => ({ part: b.part, durationMin: b.minutes, effort: b.effort })));
  } else if (input.minutes) {
    if (!STEADY.includes(type)) {
      const presets = activity.sportBucket ? presetsFor(activity.sportBucket, type).map((p) => p.label) : [];
      throw new ToolError(`Give a ${type} session \`steps\` rather than \`minutes\`${presets.length ? `. The app’s usual ones: ${presets.join(', ')}` : ''}.`);
    }
    if (input.minutes < 20) throw new ToolError('Use `steps` for a session under 20 minutes.');
    // The type's usual shape at that length.
    const length: Session = { ...base, id: 'length', sessionType: 'rest', activityTypeId: '', steps: { mainLabel: '', blocks: [{ part: 'main', durationMin: input.minutes, effort: 4 }] } };
    draft = { ...draft, steps: chooseWhat(draft, { key: '', label: '', activityTypeId: activity.id, sessionType: type }, length, types).steps };
  }
  // Unmentioned, a skipped session stays skipped.
  draft.skip = input.status ? input.status === 'skipped' : base.status === 'skipped';

  const patch: SessionPatch = patchFor(base, draft, types);
  if (input.title && input.title !== (patch.title ?? base.title)) patch.title = input.title;
  if (input.purpose !== undefined && input.purpose !== (patch.purpose ?? base.purpose)) patch.purpose = input.purpose;
  if (existing && !Object.keys(patch).length) throw new ToolError('That’s how the session already is. Nothing changed.');

  const after: Session = { ...base, ...patch };
  const summary = existing ? changeSummary(existing, after, patch, types) : `Added ${after.title} on ${formatDayShort(after.date)}`;
  const values = patchToRow(existing ? patch : { ...patch, date, title: after.title, purpose: after.purpose, steps: after.steps, load: after.load, status: 'planned' });
  const week = existing ? snap.sessions : [...snap.sessions, base];
  // It compares one week with itself; for a move to another week, both weeks are described below.
  const check =
    mondayOf(base.date) === mondayOf(date)
      ? changeCheck(base, draft, {
          monday: mondayOf(date),
          today,
          week,
          original: snap.original,
          activityTypes: types,
          phase: phaseOn(date, snap.phases),
        }).map((l) => l.text)
      : [];
  const saved = await store.saveSession(existing?.id ?? null, values, summary);
  return finish(ctx, summary, { ...after, id: saved.id }, existing ? [existing.date, date] : [date], [...firmLimits(base, after, types), ...check]);
}

function changeSummary(before: Session, after: Session, patch: SessionPatch, types: Record<string, ActivityType>): string {
  const on = formatDayShort(before.date);
  const keys = Object.keys(patch);
  if (patch.status === 'skipped') return `Skipped ${before.title} on ${on}`;
  if (keys.length === 1 && patch.date) return `Moved ${before.title} from ${on} to ${formatDayShort(after.date)}`;
  const moved = patch.date ? ` and moved it to ${formatDayShort(after.date)}` : '';
  if (patch.activityTypeId || patch.sessionType) return `Changed ${before.title} on ${on} to ${after.title}${moved}`;
  if (patch.steps !== undefined) {
    const minutes = (s: Session) => Math.round(sessionMinutes(s, types[s.activityTypeId]));
    const length = minutes(before) === minutes(after) ? 'Changed the steps of' : `Made ${minutes(after)} min (was ${minutes(before)}):`;
    return `${length} ${before.title} on ${on}${moved}`;
  }
  if (patch.status === 'planned') return `Planned ${before.title} on ${on} again${moved}`;
  if (patch.title) return `Renamed ${before.title} on ${on} to ${after.title}${moved}`;
  return `Changed the purpose of ${before.title} on ${on}${moved}`;
}

/** What every change answers with: the saved session, and how its week now looks. */
async function finish(ctx: Context, summary: string, session: Session | null, dates: IsoDate[], check: string[]) {
  const snap = await around(ctx.source, dates);
  const mondays = [...new Set(dates.map(mondayOf))].sort();
  const beside = session
    ? snap.sessions.filter((s) => s.id !== session.id && s.date === session.date && s.sessionType !== 'rest' && s.status !== 'skipped').map((s) => s.title)
    : [];
  return {
    changed: summary,
    session: session && describeSession(snap.sessions.find((s) => s.id === session.id) ?? session, snap.activityTypes),
    ...(beside.length ? { same_day: beside } : {}),
    this_change: check,
    weeks: mondays.map((m) => describeWeek(m, snap, ctx.today)),
    undo: 'Each change can be undone in the app, in Plan, under "Changes by Claude".',
  };
}

export async function moveSession(ctx: Context, { id, date }: { id: string; date: IsoDate }) {
  return upsertSession(ctx, { id, date });
}

export async function deleteSession(ctx: Context, { id }: { id: string }) {
  const s = await findSession(ctx.source, id);
  const snap = await around(ctx.source, [s.date]);
  const summary = `Removed ${s.title} on ${formatDayShort(s.date)}`;
  await ctx.store.deleteSession(id, summary);
  const notes = snap.activityTypes[s.activityTypeId]?.sportBucket === 'swim' ? ['Nothing replaces swimming. This takes a swim out of the week, so plan another.'] : [];
  if (s.isAnchor) notes.push('That was a key session, one the week is built around.');
  return finish(ctx, summary, null, [s.date], notes);
}

export interface GoalInput {
  id?: string;
  month: string;
  kind: MonthlyGoal['kind'];
  sport: SportBucket;
  description: string;
  target: number;
}

export async function setMonthlyGoal({ source, store, today }: Context, input: GoalInput) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month)) throw new ToolError('Give the month as YYYY-MM.');
  const month = `${input.month}-01`;
  if (month < `${today.slice(0, 7)}-01`) throw new ToolError('That month has passed.');
  if (input.kind === 'time' && input.sport === 'strength') throw new ToolError('Time goals come from tests: swim 400 m, bike 20 km or run 5 km.');
  const { goals } = await source.loadRange(month, lastOfMonth(month));
  const existing = input.id
    ? goals.find((g) => g.id === input.id)
    : goals.find((g) => g.month === month && g.kind === input.kind && g.sport === input.sport);
  if (input.id && !existing) throw new ToolError('There’s no goal with that id in that month. Use get_plan for the current ids.');
  const reads = `${input.description} (${formatGoalValue(input.kind, input.sport, input.target)})`;
  const summary = existing ? `Changed ${formatMonthYear(month)}’s goal “${existing.description}” to ${reads}` : `Added a goal for ${formatMonthYear(month)}: ${reads}`;
  const saved = await store.saveGoal(
    existing?.id ?? null,
    { month, kind: input.kind, sport: input.sport, description: input.description, target: input.target },
    summary,
  );
  return {
    changed: summary,
    goal_id: saved.id,
    ...(input.kind === 'time' && input.sport !== 'strength' ? { note: `Measured by the ${TEST_NAME[input.sport]} test.` } : {}),
    undo: 'This can be undone in the app, in Plan, under "Changes by Claude".',
  };
}

export interface PreferencesInput {
  days?: PreferencesUpdate['days'];
  weekday_max_minutes?: number;
  planned_hard_session?: boolean;
  length_percent?: PreferencesUpdate['lengths'];
  add_note?: string;
  remove_note?: string;
}

/** Updates my training preferences, which each new month is built from. */
export async function updateTrainingPreferences({ source, store, today }: Context, input: PreferencesInput) {
  const now = await source.loadPreferences();
  let next: ReturnType<typeof updatePreferences>;
  try {
    next = updatePreferences(
      now,
      {
        days: input.days,
        weekdayMaxMin: input.weekday_max_minutes,
        hardSession: input.planned_hard_session,
        lengths: input.length_percent,
        addNote: input.add_note,
        removeNote: input.remove_note,
      },
      'claude',
      today,
    );
  } catch (e) {
    throw new ToolError((e as Error).message);
  }
  await store.savePreferences(next.preferences, next.summary);
  return {
    changed: next.summary,
    training_preferences: describePreferences({ preferences: next.preferences, learned: [] }),
    applies_to: 'The months filled in from now on. Sessions already in the plan stay as they are; change those with upsert_session or move_session.',
    undo: 'This can be undone in the app, in Plan, under "Changes by Claude".',
  };
}
