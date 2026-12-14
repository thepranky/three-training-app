// Where the screens get their data: the Supabase backend when one is configured,
// otherwise the sample data. Both answer the same two questions.
import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, fromIsoDate, toIsoDate } from '../lib/dates';
import {
  COLUMNS,
  predictorSettingsRow,
  toActivityType,
  toLogEntry,
  toPredictorSettings,
  toMonthlyGoal,
  toPhase,
  toPrediction,
  toRace,
  toRecovery,
  toSession,
  toWorkout,
  type ActivityTypeRow,
  type LogRow,
  type PredictorSettingsRow,
  type MonthlyGoalRow,
  type PhaseRow,
  type PredictionRow,
  type RaceRow,
  type RecoveryRow,
  type SessionRow,
  type WorkoutRow,
} from './rows';
import type { SessionPatch } from '../lib/rules';
import { DEFAULT_SETTINGS, type PredictorSettings } from '../lib/predictor';
import { DEFAULT_PREFERENCES, toPreferences, type Preferences } from '../lib/preferences';
import { SEASON_START, goalMonth } from '../lib/season';
import { cleanWorkouts, matchWorkouts } from '../lib/workouts';
import * as sample from './sample';
import type {
  ActivityType,
  ClaudeChange,
  IsoDate,
  LogEntry,
  MonthlyGoal,
  Phase,
  Prediction,
  Race,
  Recovery,
  Session,
  SportBucket,
  Workout,
} from './types';

/** Everything a screen needs for the days from `from` to `to`. */
export interface PlanSnapshot {
  from: IsoDate;
  to: IsoDate;
  race: Race | null;
  phases: Phase[];
  activityTypes: Record<string, ActivityType>;
  /** Goals for the months the range touches. */
  goals: MonthlyGoal[];
  sessions: Session[];
  /** Generated sessions in the range as first planned, before any change; the week's targets. */
  original: Session[];
  /** Apple Health workouts done in the range, matched or not. */
  workouts: Workout[];
  recovery: Recovery[];
  /** Newest first, from the last five weeks. */
  predictions: Prediction[];
}

export interface SessionWithActivity {
  session: Session;
  activity: ActivityType | undefined;
  /** The Apple Health workout that completed it. */
  workout: Workout | null;
}

export interface WorkoutWithOptions {
  workout: Workout;
  /** The session it completed, if any. */
  matched: SessionWithActivity | null;
  /** That day's sessions it could be assigned to. */
  sessions: Session[];
  activityTypes: Record<string, ActivityType>;
  /** Sessions on that day already completed by another workout. */
  taken: string[];
}

export interface DataSource {
  kind: 'backend' | 'sample';
  loadRange(from: IsoDate, to: IsoDate): Promise<PlanSnapshot>;
  loadSession(id: string): Promise<SessionWithActivity | null>;
  loadWorkout(id: string): Promise<WorkoutWithOptions | null>;
  /** Changes one session. The backend logs the change in session_change. */
  updateSession(id: string, patch: SessionPatch): Promise<void>;
  /** Adds a session I planned myself; returns its id. */
  createSession(input: NewSession): Promise<string>;
  /** Changes a class's credit profile. */
  updateActivityType(id: string, patch: ActivityTypePatch): Promise<void>;
  /** Every saved estimate, newest first, for the Progress trend. */
  loadPredictions(): Promise<Prediction[]>;
  savePrediction(p: Omit<Prediction, 'timestamp'>): Promise<void>;
  /** The predictor's inputs; the defaults until some are saved. */
  loadPredictorSettings(): Promise<PredictorSettings>;
  savePredictorSettings(settings: PredictorSettings): Promise<void>;
  /** Ratings and skip notes for these workouts and sessions. */
  loadLogs(workoutIds: string[], sessionIds: string[]): Promise<LogEntry[]>;
  /** Saves a rating or a skip note, replacing the one before. */
  saveLog(entry: LogEntry): Promise<void>;
  /** Adds a workout by hand and matches it to that day's plan; returns its id. */
  addWorkout(input: NewWorkout): Promise<string>;
  /** Sets a monthly goal's current best. */
  updateGoalBest(goalId: string, best: number): Promise<void>;
  /** My training preferences file; the season's defaults until one is saved. */
  loadPreferences(): Promise<Preferences>;
  /** What Claude changed in the last two weeks, newest first. */
  loadClaudeChanges(): Promise<ClaudeChange[]>;
  /** Puts one back. Refuses, saying why, if it has been changed again since. */
  undoClaudeChange(id: string): Promise<void>;
}

/** How long Claude's changes stay listed for undo. */
const CLAUDE_CHANGE_DAYS = 14;

export type NewSession = Omit<Session, 'id'>;
export interface NewWorkout {
  date: IsoDate;
  sport: SportBucket;
  durationMin: number;
  distanceM: number | null;
}

/** Apple Health's name for each sport, so a manual workout reads like a synced one. */
const HEALTH_TYPE: Record<SportBucket, string> = {
  swim: 'swimming',
  bike: 'cycling',
  run: 'running',
  strength: 'traditionalStrengthTraining',
};

/** A manual workout starts at midday on its day, so it stays on that day in any time zone nearby. */
function middayOf(date: IsoDate): string {
  const d = fromIsoDate(date);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}
export type ActivityTypePatch = Partial<Pick<ActivityType, 'creditMinutes' | 'isHard'>>;

/** Session fields to their database columns. */
export function patchToRow(patch: SessionPatch): Record<string, unknown> {
  const columns: Record<keyof SessionPatch, string> = {
    date: 'date',
    activityTypeId: 'activity_type_id',
    sessionType: 'session_type',
    title: 'title',
    purpose: 'purpose',
    steps: 'steps',
    load: 'load',
    isAnchor: 'is_anchor',
    status: 'status',
  };
  return Object.fromEntries(
    Object.entries(patch).map(([k, v]) => [columns[k as keyof SessionPatch], v]),
  );
}

/** How far back predictions are read, enough to find last week's for the weekly change. */
const PREDICTION_LOOKBACK_DAYS = 35;

/** Start of a local day as a timestamp, for filtering workouts by when they started. */
function dayStart(iso: IsoDate): string {
  return fromIsoDate(iso).toISOString();
}

function firstOfMonth(iso: IsoDate): IsoDate {
  return `${iso.slice(0, 7)}-01`;
}

function byId(list: ActivityType[]): Record<string, ActivityType> {
  return Object.fromEntries(list.map((a) => [a.id, a]));
}

/** Supabase returns `{ data, error }`; turn an error into a thrown one. */
function rows<T>(result: { data: unknown; error: { message: string } | null }): T[] {
  if (result.error) throw new Error(result.error.message);
  return (result.data ?? []) as T[];
}

export function backendSource(db: SupabaseClient, now: () => Date = () => new Date()): DataSource {
  return {
    kind: 'backend',
    async loadRange(from, to) {
      const since = addDays(toIsoDate(now()), -PREDICTION_LOOKBACK_DAYS);
      const [race, phases, types, goals, sessions, original, workouts, recovery, predictions] = await Promise.all([
        db.from('race').select(COLUMNS.race).order('date').limit(1),
        db.from('phase').select(COLUMNS.phase).order('start_date'),
        db.from('activity_type').select(COLUMNS.activity_type),
        db.from('monthly_goal').select(COLUMNS.monthly_goal).gte('month', firstOfMonth(from)).lte('month', goalMonth(to) > to ? goalMonth(to) : to),
        db.from('session').select(COLUMNS.session).gte('date', from).lte('date', to).order('date'),
        db
          .from('session_change')
          .select('after')
          .eq('what', 'created')
          .eq('after->>source', 'generated')
          // December 2026 was planned and then scrapped; its history isn't a target.
          .gte('after->>date', from > SEASON_START ? from : SEASON_START)
          .lte('after->>date', to),
        db
          .from('workout')
          .select(COLUMNS.workout)
          .gte('start_at', dayStart(from))
          .lt('start_at', dayStart(addDays(to, 1)))
          .order('start_at'),
        db.from('recovery').select(COLUMNS.recovery).gte('date', from).lte('date', to).order('date'),
        db
          .from('prediction')
          .select(COLUMNS.prediction)
          .gte('created_at', since)
          .order('created_at', { ascending: false }),
      ]);
      const raceRows = rows<RaceRow>(race);
      return {
        from,
        to,
        race: raceRows[0] ? toRace(raceRows[0]) : null,
        phases: rows<PhaseRow>(phases).map(toPhase),
        activityTypes: byId(rows<ActivityTypeRow>(types).map(toActivityType)),
        goals: rows<MonthlyGoalRow>(goals).map(toMonthlyGoal),
        sessions: rows<SessionRow>(sessions).map(toSession),
        original: rows<{ after: SessionRow }>(original).map((r) => toSession(r.after)),
        workouts: cleanWorkouts(rows<WorkoutRow>(workouts).map(toWorkout)),
        recovery: rows<RecoveryRow>(recovery).map(toRecovery),
        predictions: rows<PredictionRow>(predictions).map(toPrediction),
      };
    },
    async loadSession(id) {
      const result = await db.from('session').select(COLUMNS.session).eq('id', id).maybeSingle();
      if (result.error) throw new Error(result.error.message);
      if (!result.data) return null;
      const session = toSession(result.data as SessionRow);
      const [type, workout] = await Promise.all([
        db.from('activity_type').select(COLUMNS.activity_type).eq('id', session.activityTypeId).maybeSingle(),
        db.from('workout').select(COLUMNS.workout).eq('matched_session_id', id).maybeSingle(),
      ]);
      if (type.error) throw new Error(type.error.message);
      if (workout.error) throw new Error(workout.error.message);
      return {
        session,
        activity: type.data ? toActivityType(type.data as ActivityTypeRow) : undefined,
        workout: workout.data ? toWorkout(workout.data as WorkoutRow) : null,
      };
    },
    async loadWorkout(id) {
      const result = await db.from('workout').select(COLUMNS.workout).eq('id', id).maybeSingle();
      if (result.error) throw new Error(result.error.message);
      if (!result.data) return null;
      const workout = toWorkout(result.data as WorkoutRow);
      const [sessions, types, others] = await Promise.all([
        db.from('session').select(COLUMNS.session).eq('date', workout.date),
        db.from('activity_type').select(COLUMNS.activity_type),
        db
          .from('workout')
          .select(COLUMNS.workout)
          .gte('start_at', dayStart(workout.date))
          .lt('start_at', dayStart(addDays(workout.date, 1))),
      ]);
      const daySessions = rows<SessionRow>(sessions).map(toSession);
      const activityTypes = byId(rows<ActivityTypeRow>(types).map(toActivityType));
      const matchedSession = daySessions.find((s) => s.id === workout.matchedSessionId);
      return {
        workout,
        matched: matchedSession
          ? { session: matchedSession, activity: activityTypes[matchedSession.activityTypeId], workout }
          : null,
        sessions: daySessions,
        activityTypes,
        taken: rows<WorkoutRow>(others)
          .map((w) => w.matched_session_id)
          .filter((sid): sid is string => !!sid && sid !== workout.matchedSessionId),
      };
    },
    async updateSession(id, patch) {
      const result = await db.from('session').update(patchToRow(patch)).eq('id', id).select('id');
      if (result.error) throw new Error(result.error.message);
      // Row-level security turns an update of someone else's or a deleted row into no update.
      if (!result.data?.length) throw new Error('This session no longer exists.');
    },
    async createSession(input) {
      const result = await db
        .from('session')
        .insert({
          date: input.date,
          activity_type_id: input.activityTypeId,
          session_type: input.sessionType,
          title: input.title,
          purpose: input.purpose,
          steps: input.steps,
          load: input.load,
          is_anchor: input.isAnchor,
          status: input.status,
          source: input.source,
        })
        .select('id')
        .single();
      if (result.error) throw new Error(result.error.message);
      return (result.data as { id: string }).id;
    },
    async updateActivityType(id, patch) {
      const row: Record<string, unknown> = {};
      if (patch.creditMinutes !== undefined) row.credit_minutes = patch.creditMinutes;
      if (patch.isHard !== undefined) row.is_hard = patch.isHard;
      const result = await db.from('activity_type').update(row).eq('id', id).select('id');
      if (result.error) throw new Error(result.error.message);
      if (!result.data?.length) throw new Error('This activity no longer exists.');
    },
    async loadPredictions() {
      const result = await db.from('prediction').select(COLUMNS.prediction).order('created_at', { ascending: false });
      return rows<PredictionRow>(result).map(toPrediction);
    },
    async savePrediction(p) {
      const result = await db.from('prediction').insert({
        swim_min: p.legs.swimMin,
        t1_min: p.legs.t1Min,
        bike_min: p.legs.bikeMin,
        t2_min: p.legs.t2Min,
        run_min: p.legs.runMin,
        range_low_min: p.rangeMin[0],
        range_high_min: p.rangeMin[1],
      });
      if (result.error) throw new Error(result.error.message);
    },
    async loadPredictorSettings() {
      const result = await db.from('predictor_settings').select(COLUMNS.predictor_settings).maybeSingle();
      if (result.error) throw new Error(result.error.message);
      return result.data ? toPredictorSettings(result.data as PredictorSettingsRow) : DEFAULT_SETTINGS;
    },
    async savePredictorSettings(settings) {
      const result = await db
        .from('predictor_settings')
        .upsert({ ...predictorSettingsRow(settings), updated_at: now().toISOString() }, { onConflict: 'user_id' });
      if (result.error) throw new Error(result.error.message);
    },
    async loadLogs(workoutIds, sessionIds) {
      const filters = [
        ...(workoutIds.length ? [`workout_id.in.(${workoutIds.join(',')})`] : []),
        ...(sessionIds.length ? [`session_id.in.(${sessionIds.join(',')})`] : []),
      ];
      if (!filters.length) return [];
      const result = await db.from('log').select(COLUMNS.log).or(filters.join(','));
      return rows<LogRow>(result).map(toLogEntry);
    },
    async saveLog(entry) {
      const row: Record<string, unknown> = entry.workoutId
        ? { workout_id: entry.workoutId, effort: entry.effort, note: entry.note }
        : { session_id: entry.sessionId, effort: entry.effort, note: entry.note };
      const result = await db.from('log').upsert(row, { onConflict: entry.workoutId ? 'workout_id' : 'session_id' });
      if (result.error) throw new Error(result.error.message);
    },
    async addWorkout(input) {
      const inserted = await db
        .from('workout')
        .insert({
          healthkit_id: `manual-${now().getTime()}-${Math.random().toString(36).slice(2, 8)}`,
          start_at: middayOf(input.date),
          sport: input.sport,
          healthkit_type: HEALTH_TYPE[input.sport],
          duration_min: input.durationMin,
          distance_m: input.distanceM,
          manual: true,
        })
        .select(COLUMNS.workout)
        .single();
      if (inserted.error) throw new Error(inserted.error.message);
      const workout = toWorkout(inserted.data as WorkoutRow);
      // Match it like a synced workout: same day, same sport, an open session.
      const [daySessions, types, dayWorkouts] = await Promise.all([
        db.from('session').select(COLUMNS.session).eq('date', input.date),
        db.from('activity_type').select(COLUMNS.activity_type),
        db
          .from('workout')
          .select(COLUMNS.workout)
          .gte('start_at', dayStart(input.date))
          .lt('start_at', dayStart(addDays(input.date, 1))),
      ]);
      const others = rows<WorkoutRow>(dayWorkouts).map(toWorkout).filter((w) => w.id !== workout.id);
      const [match] = matchWorkouts(
        [...others.filter((w) => w.matchedSessionId), workout],
        rows<SessionRow>(daySessions).map(toSession),
        byId(rows<ActivityTypeRow>(types).map(toActivityType)),
      );
      if (match) {
        const linked = await db.from('workout').update({ matched_session_id: match.sessionId }).eq('id', workout.id);
        if (linked.error) throw new Error(linked.error.message);
        const done = await db.from('session').update({ status: 'done' }).eq('id', match.sessionId);
        if (done.error) throw new Error(done.error.message);
      }
      return workout.id;
    },
    async updateGoalBest(goalId, best) {
      const result = await db.from('monthly_goal').update({ current_best: best }).eq('id', goalId).select('id');
      if (result.error) throw new Error(result.error.message);
      if (!result.data?.length) throw new Error('This goal no longer exists.');
    },
    async loadPreferences() {
      const result = await db.from('plan_preferences').select('body').maybeSingle();
      if (result.error) throw new Error(result.error.message);
      return toPreferences(result.data?.body);
    },
    async loadClaudeChanges() {
      const since = new Date(now().getTime() - CLAUDE_CHANGE_DAYS * 86_400_000).toISOString();
      const result = await db
        .from('connector_change')
        .select('id, summary, created_at, undone_at')
        .gte('created_at', since)
        .order('seq', { ascending: false })
        .limit(50);
      return rows<{ id: string; summary: string; created_at: string; undone_at: string | null }>(result).map((r) => ({
        id: r.id,
        summary: r.summary,
        createdAt: r.created_at,
        undone: r.undone_at !== null,
      }));
    },
    async undoClaudeChange(id) {
      const { error } = await db.rpc('undo_connector_change', { p_change_id: id });
      if (error) throw new Error(error.message);
    },
  };
}

// Sample data has no database, so changes are kept in memory until the app restarts.
// The sample plan covers three months back and six ahead, with a workout for each session done.
interface SampleStore {
  sessions: Session[];
  activityTypes: Record<string, ActivityType>;
  workouts: Workout[];
  predictions: Prediction[];
  settings: PredictorSettings;
  logs: LogEntry[];
  goalBest: Record<string, number>;
  added: number;
}
let store: SampleStore | null = null;

function sampleStore(now: Date): SampleStore {
  if (!store) {
    const data = sample.buildSampleData(now);
    const sessions = sample.withSampleTests(
      sample.samplePlan(addDays(data.today, -90), addDays(data.today, 180), data.today),
      data.today,
    );
    store = {
      sessions,
      activityTypes: Object.fromEntries(Object.entries(data.activityTypes).map(([k, v]) => [k, { ...v }])),
      workouts: sample.sampleWorkouts(sessions, data.today),
      predictions: sample.samplePredictions(now),
      settings: DEFAULT_SETTINGS,
      logs: sample.sampleLogs(sessions, data.today),
      goalBest: {},
      added: 0,
    };
  }
  return store;
}

export function sampleSource(now: () => Date = () => new Date()): DataSource {
  return {
    kind: 'sample',
    async loadRange(from, to) {
      const data = sample.buildSampleData(now());
      const st = sampleStore(now());
      const goal = data.monthlyGoal;
      return {
        from,
        to,
        race: data.race,
        phases: data.phases,
        activityTypes: st.activityTypes,
        goals: [{ ...goal, currentBest: st.goalBest[goal.id] ?? goal.currentBest }],
        sessions: st.sessions.filter((x) => x.date >= from && x.date <= to).sort((x, y) => x.date.localeCompare(y.date)),
        original: sample.samplePlan(from, to, data.today),
        workouts: st.workouts.filter((w) => w.date >= from && w.date <= to),
        recovery: data.recovery.filter((r) => r.date >= from && r.date <= to),
        predictions: st.predictions.filter((p) => p.timestamp >= addDays(data.today, -35)),
      };
    },
    async loadSession(id) {
      const st = sampleStore(now());
      const session = st.sessions.find((x) => x.id === id);
      if (!session) return null;
      const workout = st.workouts.find((w) => w.matchedSessionId === id) ?? null;
      return { session, activity: st.activityTypes[session.activityTypeId], workout };
    },
    async loadWorkout(id) {
      const st = sampleStore(now());
      const workout = st.workouts.find((w) => w.id === id);
      if (!workout) return null;
      const session = workout.matchedSessionId ? st.sessions.find((x) => x.id === workout.matchedSessionId) : undefined;
      return {
        workout,
        matched: session ? { session, activity: st.activityTypes[session.activityTypeId], workout } : null,
        sessions: st.sessions.filter((x) => x.date === workout.date),
        activityTypes: st.activityTypes,
        taken: st.workouts
          .filter((w) => w.id !== id && w.date === workout.date && w.matchedSessionId)
          .map((w) => w.matchedSessionId as string),
      };
    },
    async updateSession(id, patch) {
      const st = sampleStore(now());
      st.sessions = st.sessions.map((x) => (x.id === id ? { ...x, ...patch } : x));
    },
    async createSession(input) {
      const st = sampleStore(now());
      const id = `sample-added-${++st.added}`;
      st.sessions = [...st.sessions, { ...input, id }];
      return id;
    },
    async updateActivityType(id, patch) {
      const st = sampleStore(now());
      st.activityTypes = { ...st.activityTypes, [id]: { ...st.activityTypes[id], ...patch } };
    },
    async loadPredictions() {
      return [...sampleStore(now()).predictions];
    },
    async savePrediction(p) {
      const st = sampleStore(now());
      st.predictions = [{ ...p, timestamp: now().toISOString() }, ...st.predictions];
    },
    async loadPredictorSettings() {
      return sampleStore(now()).settings;
    },
    async savePredictorSettings(settings) {
      sampleStore(now()).settings = settings;
    },
    async loadLogs(workoutIds, sessionIds) {
      return sampleStore(now()).logs.filter(
        (l) => (l.workoutId && workoutIds.includes(l.workoutId)) || (l.sessionId && sessionIds.includes(l.sessionId)),
      );
    },
    async saveLog(entry) {
      const st = sampleStore(now());
      const same = (l: LogEntry) => (entry.workoutId ? l.workoutId === entry.workoutId : l.sessionId === entry.sessionId);
      st.logs = [...st.logs.filter((l) => !same(l)), entry];
    },
    async addWorkout(input) {
      const st = sampleStore(now());
      const workout: Workout = {
        id: `sample-manual-${++st.added}`,
        healthkitId: `manual-${st.added}`,
        startAt: middayOf(input.date),
        date: input.date,
        sport: input.sport,
        healthkitType: HEALTH_TYPE[input.sport],
        durationMin: input.durationMin,
        distanceM: input.distanceM,
        avgHr: null,
        maxHr: null,
        matchedSessionId: null,
        manual: true,
      };
      const [match] = matchWorkouts(
        [...st.workouts.filter((w) => w.date === input.date && w.matchedSessionId), workout],
        st.sessions.filter((x) => x.date === input.date),
        st.activityTypes,
      );
      if (match) {
        workout.matchedSessionId = match.sessionId;
        st.sessions = st.sessions.map((x) => (x.id === match.sessionId ? { ...x, status: 'done' } : x));
      }
      st.workouts = [...st.workouts, workout];
      return workout.id;
    },
    async updateGoalBest(goalId, best) {
      sampleStore(now()).goalBest[goalId] = best;
    },
    async loadPreferences() {
      return DEFAULT_PREFERENCES;
    },
    async loadClaudeChanges() {
      // The connector needs the backend.
      return [];
    },
    async undoClaudeChange() {},
  };
}
