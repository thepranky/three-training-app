// Changing a session (brief, "Editing a session"), as plain code: the choices the change
// sheet offers, the change they make, and what the change does to the week.
//
//   When:  move to another day this week, optionally for the same session in future weeks
//   What:  another session type of the same sport, or a class
//   How much / how hard: fixed presets per type, or the steps edited directly
//   Skip:  an anchor gets a make-up slot; a flexible session gets none
import type { ActivityType, IsoDate, Phase, Session, SessionSteps, SessionType, SportBucket, Step } from '../data/types';
import { addDays, daysBetween, fromIsoDate, weekdayLong } from './dates';
import { stepsLoad } from './load';
import { sessionMinutes } from './plan';
import {
  creditedMinutes,
  easySteps,
  inWeek,
  isHard,
  makeUpPatch,
  makeUpSlot,
  weekTargets,
  type SessionPatch,
} from './rules';
import { totalMinutes } from './shape';

// ---------------------------------------------------------------- session types

/** The session types each sport offers, in the order the sheet shows them. */
export const TYPES_BY_SPORT: Record<SportBucket, SessionType[]> = {
  run: ['easy', 'tempo', 'intervals', 'long', 'test'],
  bike: ['easy', 'endurance', 'tempo', 'intervals', 'long', 'test'],
  swim: ['technique', 'easy', 'endurance', 'intervals', 'test'],
  strength: ['strength'],
};

const SPORT_NOUN: Record<SportBucket, string> = { run: 'run', bike: 'ride', swim: 'swim', strength: 'strength' };

/** Test distances as they read: swim 400 m, bike 20 km, run 5 km (src/lib/predictor.ts). */
export const TEST_NAME: Record<'swim' | 'bike' | 'run', string> = { swim: 'Swim 400 m', bike: 'Bike 20 km', run: 'Run 5 km' };

/** "Easy run", "Tempo ride", "Run intervals", "Gym strength day". */
export function titleFor(activity: ActivityType, type: SessionType): string {
  if (activity.creditMinutes || type === 'class') return activity.name;
  if (type === 'rest') return 'Rest';
  const sport = activity.sportBucket;
  if (!sport) return activity.name;
  if (sport === 'strength') return activity.name;
  if (type === 'test') return `${TEST_NAME[sport]} test`;
  const noun = SPORT_NOUN[sport];
  if (type === 'intervals') return `${noun === 'ride' ? 'Bike' : noun.charAt(0).toUpperCase() + noun.slice(1)} intervals`;
  const adjective = { easy: 'Easy', tempo: 'Tempo', long: 'Long', endurance: 'Endurance', technique: 'Technique', brick: 'Brick' }[
    type as 'easy'
  ];
  return `${adjective ?? 'Easy'} ${noun}`;
}

const PURPOSE: Partial<Record<SessionType, string>> = {
  easy: 'Easy aerobic time that adds up without tiring you.',
  endurance: 'Aerobic base for the race distance.',
  long: 'Builds the endurance to go the full distance.',
  tempo: 'Builds the pace you can hold when your legs are tired.',
  intervals: 'Short hard efforts that lift your top speed.',
  technique: 'Smoother stroke for less effort.',
  strength: 'Strength that protects against injury.',
  test: 'A timed effort that updates the predicted finish.',
};

export function purposeFor(activity: ActivityType, type: SessionType): string {
  if (activity.creditMinutes) return 'Counts towards the plan by its credit profile.';
  return PURPOSE[type] ?? '';
}

/** What the main set does, for its label: "3 × 8 min tempo", "28 min easy". */
const TYPE_WORD: Partial<Record<SessionType, string>> = {
  easy: 'easy',
  endurance: 'steady',
  long: 'steady',
  tempo: 'tempo',
  intervals: 'hard',
  technique: 'drills',
  strength: 'strength',
  brick: 'brick',
  test: 'timed',
};

/** The label under the workout shape, from the main set: repeats read "N × M min". */
export function mainLabelFor(type: SessionType, blocks: Step[]): string {
  const main = blocks.filter((b) => b.part === 'main');
  const word = TYPE_WORD[type] ?? '';
  const work = main.filter((b) => b.effort >= 7);
  if (work.length >= 2 && work.every((b) => b.durationMin === work[0].durationMin)) {
    return `${work.length} × ${work[0].durationMin} min ${word}`.trim();
  }
  const minutes = main.reduce((sum, b) => sum + b.durationMin, 0);
  return `${minutes} min ${word}`.trim();
}

// ---------------------------------------------------------------- presets

export interface Preset {
  label: string;
  steps: SessionSteps;
}

function withWarmCool(type: SessionType, main: Step[], warm = 10, cool = 10): SessionSteps {
  const blocks: Step[] = [
    { part: 'warmup', durationMin: warm, effort: 3 },
    ...main,
    { part: 'cooldown', durationMin: cool, effort: 3 },
  ];
  return { mainLabel: mainLabelFor(type, blocks), blocks };
}

/** `n` efforts of `work` minutes with `rest` minutes easy between. */
function repeats(n: number, work: number, effort: number, rest: number): Step[] {
  return Array.from({ length: n }, (_, i) => [
    { part: 'main' as const, durationMin: work, effort },
    ...(i < n - 1 ? [{ part: 'main' as const, durationMin: rest, effort: 3 }] : []),
  ]).flat();
}

function steady(type: SessionType, minutes: number, effort: number): Preset {
  if (type === 'easy') return { label: `${minutes} min`, steps: easySteps(minutes) };
  return {
    label: `${minutes} min`,
    steps: withWarmCool(type, [{ part: 'main', durationMin: Math.max(1, minutes - 20), effort }]),
  };
}

function interval(type: SessionType, n: number, work: number, effort: number, rest: number): Preset {
  return { label: `${n} × ${work} min`, steps: withWarmCool(type, repeats(n, work, effort, rest)) };
}

/** A test: warm up, the timed effort at 9 of 10, cool down. Its length is a guess at the time. */
function test(sport: 'swim' | 'bike' | 'run', warm: number, effort: number, cool: number): Preset {
  const distance = TEST_NAME[sport].replace(/^\S+ /, '');
  return {
    label: distance,
    steps: {
      mainLabel: `${distance} timed`,
      blocks: [
        { part: 'warmup', durationMin: warm, effort: 3 },
        { part: 'main', durationMin: effort, effort: 9 },
        { part: 'cooldown', durationMin: cool, effort: 3 },
      ],
    },
  };
}

/** Fixed presets per type (brief: "e.g. tempo 3 × 8, 2 × 12, 5 × 5"). Classes have none. */
export function presetsFor(sport: SportBucket | null, type: SessionType): Preset[] {
  switch (`${sport}:${type}`) {
    case 'run:easy':
      return [30, 40, 50].map((m) => steady('easy', m, 4));
    case 'run:tempo':
      return [interval('tempo', 3, 8, 8, 2), interval('tempo', 2, 12, 8, 3), interval('tempo', 5, 5, 8, 1)];
    case 'run:intervals':
      return [interval('intervals', 6, 3, 9, 2), interval('intervals', 8, 2, 9, 1), interval('intervals', 5, 4, 9, 2)];
    case 'run:long':
      return [60, 75, 90].map((m) => steady('long', m, 5));
    case 'bike:easy':
      return [40, 60, 75].map((m) => steady('easy', m, 4));
    case 'bike:endurance':
      return [60, 75, 90].map((m) => steady('endurance', m, 6));
    case 'bike:tempo':
      return [interval('tempo', 3, 10, 8, 3), interval('tempo', 2, 15, 8, 5), interval('tempo', 4, 8, 8, 2)];
    case 'bike:intervals':
      return [interval('intervals', 6, 3, 9, 2), interval('intervals', 5, 5, 9, 3)];
    case 'bike:long':
      return [90, 120, 150].map((m) => steady('long', m, 5));
    case 'swim:technique':
      return [30, 40, 50].map((m) => steady('technique', m, 5));
    case 'swim:easy':
      return [30, 40, 45].map((m) => steady('easy', m, 4));
    case 'swim:endurance':
      return [30, 40, 45].map((m) => steady('endurance', m, 6));
    case 'swim:intervals':
      return [interval('intervals', 8, 2, 8, 1), interval('intervals', 6, 3, 8, 1)];
    case 'swim:test':
      return [test('swim', 10, 9, 5)];
    case 'bike:test':
      return [test('bike', 15, 45, 10)];
    case 'run:test':
      return [test('run', 10, 27, 10)];
    case 'strength:strength':
      return [30, 45, 60].map((m) => ({
        label: `${m} min`,
        steps: withWarmCool('strength', [{ part: 'main', durationMin: m - 10, effort: 6 }], 5, 5),
      }));
    default:
      return [];
  }
}

/** As many repeats as fit the time with at least 10 minutes of warm-up and cool-down. */
function fitRepeats(type: SessionType, minutes: number, work: number, effort: number, rest: number, max: number): SessionSteps {
  const n = Math.max(1, Math.min(max, Math.floor((minutes - 10 + rest) / (work + rest))));
  const spare = minutes - (n * work + (n - 1) * rest);
  return withWarmCool(type, repeats(n, work, effort, rest), Math.ceil(spare / 2), Math.floor(spare / 2));
}

/** The session's usual shape at exactly this length (20 minutes or more), for the block builder. */
export function stepsFor(sport: SportBucket, type: SessionType, minutes: number): SessionSteps {
  if (type === 'intervals') return sport === 'swim' ? fitRepeats(type, minutes, 2, 8, 1, 8) : fitRepeats(type, minutes, 1, 8, 2, 6);
  if (type === 'tempo') return fitRepeats(type, minutes, 8, 8, 2, 3);
  if (type === 'strength') return withWarmCool(type, [{ part: 'main', durationMin: minutes - 10, effort: 6 }], 5, 5);
  if (type === 'easy') return easySteps(minutes);
  // Under half an hour, 10 minutes either side would leave next to nothing in the middle.
  const side = minutes >= 30 ? 10 : 5;
  return withWarmCool(type, [{ part: 'main', durationMin: minutes - 2 * side, effort: type === 'endurance' ? 6 : 5 }], side, side);
}

/**
 * Whether two step plans are the same, so the sheet can show which preset is chosen.
 * Compares fields, not JSON text: Postgres jsonb stores object keys in its own order.
 */
export function sameSteps(a: SessionSteps | null, b: SessionSteps | null): boolean {
  if (!a || !b) return !a && !b;
  return (
    a.blocks.length === b.blocks.length &&
    a.blocks.every((x, i) => {
      const y = b.blocks[i];
      return x.part === y.part && x.durationMin === y.durationMin && x.effort === y.effort;
    })
  );
}

// ---------------------------------------------------------------- what

export interface WhatOption {
  key: string;
  label: string;
  activityTypeId: string;
  sessionType: SessionType;
}

/** "1Rebel spin" → "1Rebel", "Hyrox class" → "Hyrox", "Gym strength day" → "Gym". */
export function shortName(activity: ActivityType): string {
  return activity.name.replace(/ (class|spin|strength day)$/i, '');
}

/**
 * What a session can become: the other types of its own sport (or each sport's easy session,
 * for a class), then the classes and the gym (canvas: Easy run, Tempo, Intervals, Barry's, …).
 */
export function whatOptions(session: Session, activityTypes: Record<string, ActivityType>): WhatOption[] {
  const all = Object.values(activityTypes);
  const own = activityTypes[session.activityTypeId];
  const plain = (sport: SportBucket) => all.find((a) => a.sportBucket === sport && !a.creditMinutes && a.code !== 'REST');
  const options: WhatOption[] = [];
  const sport = own && !own.creditMinutes ? own.sportBucket : null;
  if (sport && sport !== 'strength') {
    for (const type of TYPES_BY_SPORT[sport]) {
      const label = type === TYPES_BY_SPORT[sport][0] ? titleFor(own, type) : type.charAt(0).toUpperCase() + type.slice(1);
      options.push({ key: `${own.id}:${type}`, label, activityTypeId: own.id, sessionType: type });
    }
  } else {
    for (const s of ['swim', 'bike', 'run'] as const) {
      const a = plain(s);
      if (a) options.push({ key: `${a.id}:easy`, label: titleFor(a, 'easy'), activityTypeId: a.id, sessionType: 'easy' });
    }
    for (const s of ['swim', 'bike', 'run'] as const) {
      const a = plain(s);
      if (a) options.push({ key: `${a.id}:test`, label: `${TEST_NAME[s].split(' ')[0]} test`, activityTypeId: a.id, sessionType: 'test' });
    }
  }
  for (const a of all.filter((x) => x.creditMinutes).sort((x, y) => x.code.localeCompare(y.code))) {
    options.push({ key: `${a.id}:class`, label: shortName(a), activityTypeId: a.id, sessionType: 'class' });
  }
  const gym = plain('strength');
  if (gym && sport !== 'strength') {
    options.push({ key: `${gym.id}:strength`, label: shortName(gym), activityTypeId: gym.id, sessionType: 'strength' });
  }
  return options;
}

// ---------------------------------------------------------------- the draft

/** The change being made, before it's saved. */
export interface Draft {
  date: IsoDate;
  activityTypeId: string;
  sessionType: SessionType;
  steps: SessionSteps | null;
  skip: boolean;
  /** Anchors only: move it into the make-up slot when skipping. */
  makeUp: boolean;
  /** Make the same change to this session in the rest of the phase. */
  applyToFuture: boolean;
}

export function draftFrom(session: Session): Draft {
  return {
    date: session.date,
    activityTypeId: session.activityTypeId,
    sessionType: session.sessionType,
    steps: session.steps,
    skip: session.status === 'skipped',
    makeUp: true,
    applyToFuture: false,
  };
}

/** Picks a new "what". A steady type keeps the session's length; a set type takes its first preset. */
export function chooseWhat(
  draft: Draft,
  option: WhatOption,
  session: Session,
  activityTypes: Record<string, ActivityType>,
): Draft {
  const next = { ...draft, activityTypeId: option.activityTypeId, sessionType: option.sessionType };
  if (option.activityTypeId === session.activityTypeId && option.sessionType === session.sessionType) {
    return { ...next, steps: session.steps };
  }
  const activity = activityTypes[option.activityTypeId];
  if (option.sessionType === 'class' || !activity?.sportBucket) return { ...next, steps: null };
  const presets = presetsFor(activity.sportBucket, option.sessionType);
  const minutes = sessionMinutes(session, activityTypes[session.activityTypeId]);
  const isSteady = ['easy', 'endurance', 'long', 'technique', 'strength'].includes(option.sessionType);
  if (isSteady && minutes >= 20) {
    if (option.sessionType === 'easy') return { ...next, steps: easySteps(minutes) };
    return {
      ...next,
      steps: withWarmCool(option.sessionType, [{ part: 'main', durationMin: Math.round(minutes) - 20, effort: option.sessionType === 'endurance' ? 6 : 5 }]),
    };
  }
  return { ...next, steps: presets[0]?.steps ?? null };
}

/** Steps edited by hand get a fresh label. */
export function withLabel(type: SessionType, blocks: Step[]): SessionSteps {
  return { mainLabel: mainLabelFor(type, blocks), blocks };
}

function loadOf(steps: SessionSteps | null, activity: ActivityType | undefined): number {
  if (steps) return stepsLoad(steps);
  if (activity?.creditMinutes) {
    const minutes = Object.values(activity.creditMinutes).reduce((s, m) => s + (m ?? 0), 0);
    return (minutes * (activity.isHard ? 8 : 5)) / 10;
  }
  return 0;
}

/** The fields the draft changes on the session. Empty when nothing changes. */
export function patchFor(session: Session, draft: Draft, activityTypes: Record<string, ActivityType>): SessionPatch {
  const patch: SessionPatch = {};
  if (draft.date !== session.date) patch.date = draft.date;
  if (draft.skip && session.status !== 'skipped') patch.status = 'skipped';
  if (!draft.skip && session.status === 'skipped') patch.status = 'planned';
  const whatChanged = draft.activityTypeId !== session.activityTypeId || draft.sessionType !== session.sessionType;
  const stepsChanged = !sameSteps(draft.steps, session.steps);
  if (whatChanged || stepsChanged) {
    const activity = activityTypes[draft.activityTypeId];
    const steps = draft.steps ? withLabel(draft.sessionType, draft.steps.blocks) : null;
    if (whatChanged) {
      patch.activityTypeId = draft.activityTypeId;
      patch.sessionType = draft.sessionType;
      if (activity) {
        patch.title = titleFor(activity, draft.sessionType);
        patch.purpose = purposeFor(activity, draft.sessionType);
      }
    }
    patch.steps = steps;
    patch.load = loadOf(steps, activity);
  }
  return patch;
}

/** The primary button: says what will happen. */
export function changeLabel(session: Session, draft: Draft, activityTypes: Record<string, ActivityType>): string {
  const patch = patchFor(session, draft, activityTypes);
  const keys = Object.keys(patch).filter((k) => !['title', 'purpose', 'load', 'steps'].includes(k));
  const stepsOnly = Object.keys(patch).length > 0 && keys.length === 0;
  if (draft.skip && session.status !== 'skipped') return 'Skip it';
  if (Object.keys(patch).length === 0) return 'No changes';
  if (stepsOnly) {
    const minutes = draft.steps ? Math.round(totalMinutes(draft.steps)) : 0;
    return `Make it ${minutes} min`;
  }
  if (keys.length === 1 && patch.date) return `Move to ${weekdayLong(patch.date)}`;
  if (keys.every((k) => k === 'activityTypeId' || k === 'sessionType') && patch.title) {
    if (patch.sessionType === 'class') return `Swap for ${patch.title}`;
    const t = patch.title.toLowerCase();
    return `Make it ${/^[aeiou]/.test(t) ? 'an' : 'a'} ${t}`;
  }
  return 'Save changes';
}

// ---------------------------------------------------------------- applying it

/** The session as the draft would leave it. */
export function applied(session: Session, draft: Draft, activityTypes: Record<string, ActivityType>): Session {
  return { ...session, ...patchFor(session, draft, activityTypes) };
}

/**
 * The same session in future weeks: same weekday, activity and type, still planned and
 * generated, up to the end of the phase. "Apply to future Thursdays".
 */
export function futureMatches(session: Session, later: Session[], phase: Phase | undefined): Session[] {
  const weekday = fromIsoDate(session.date).getDay();
  return later.filter(
    (s) =>
      s.id !== session.id &&
      s.date > session.date &&
      (!phase || s.date <= phase.end) &&
      fromIsoDate(s.date).getDay() === weekday &&
      s.activityTypeId === session.activityTypeId &&
      s.sessionType === session.sessionType &&
      s.title === session.title &&
      (s.status === 'planned' || s.status === 'suggested'),
  );
}

/** The draft carried to another week's session: the same move in days, the same what and how much. */
export function draftForFuture(session: Session, draft: Draft, match: Session): Draft {
  return { ...draft, date: addDays(match.date, daysBetween(session.date, draft.date)), skip: false };
}

export interface ChangeWrite {
  sessionId: string;
  patch: SessionPatch;
}

/** Every write the change makes: the session, its make-up slot, and future weeks if asked. */
export function changeWrites(
  session: Session,
  draft: Draft,
  week: Session[],
  later: Session[],
  activityTypes: Record<string, ActivityType>,
  phase: Phase | undefined,
  today: IsoDate,
): ChangeWrite[] {
  const writes: ChangeWrite[] = [];
  const patch = patchFor(session, draft, activityTypes);
  if (Object.keys(patch).length) writes.push({ sessionId: session.id, patch });
  if (draft.skip && session.isAnchor && draft.makeUp && session.status !== 'skipped') {
    const slot = makeUpSlot(session, week, today, activityTypes);
    if (slot) writes.push({ sessionId: slot.id, patch: makeUpPatch(session) });
  }
  if (draft.applyToFuture && !draft.skip) {
    for (const m of futureMatches(session, later, phase)) {
      const p = patchFor(m, draftForFuture(session, draft, m), activityTypes);
      if (Object.keys(p).length) writes.push({ sessionId: m.id, patch: p });
    }
  }
  return writes;
}

// ---------------------------------------------------------------- week check

export interface CheckLine {
  /** ok: a rule the week now meets; note: something to know. */
  kind: 'ok' | 'note';
  text: string;
}

const BUCKET_NAME: Record<SportBucket, string> = { swim: 'Swim', bike: 'Bike', run: 'Run', strength: 'Strength' };

function longestHardStreak(week: Session[], monday: IsoDate, activityTypes: Record<string, ActivityType>, today: IsoDate): number {
  let best = 0;
  let run = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const hard = week.some(
      (s) =>
        s.date === d &&
        s.status !== 'skipped' &&
        (s.status === 'done' || s.date >= today) &&
        isHard(s, activityTypes[s.activityTypeId]),
    );
    run = hard ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

function hardCount(week: Session[], activityTypes: Record<string, ActivityType>, today: IsoDate): number {
  return week.filter(
    (s) => s.status !== 'skipped' && (s.status === 'done' || s.date >= today) && isHard(s, activityTypes[s.activityTypeId]),
  ).length;
}

function minutesBy(week: Session[], activityTypes: Record<string, ActivityType>, today: IsoDate): Record<SportBucket, number> {
  const out = { swim: 0, bike: 0, run: 0, strength: 0 };
  for (const s of week) {
    if (s.status === 'skipped' || (s.status !== 'done' && s.date < today)) continue;
    for (const [b, m] of Object.entries(creditedMinutes(s, activityTypes[s.activityTypeId]))) out[b as SportBucket] += m ?? 0;
  }
  return out;
}

function restDays(week: Session[], monday: IsoDate): number {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) =>
    week.filter((s) => s.date === d && s.status !== 'skipped').every((s) => s.sessionType === 'rest'),
  ).length;
}

export interface WeekCheckContext {
  monday: IsoDate;
  today: IsoDate;
  week: Session[];
  original: Session[];
  activityTypes: Record<string, ActivityType>;
  phase: Phase | undefined;
}

/** The sheet's live week check (canvas: "No third hard day in a row", "Run time unchanged", …). */
export function changeCheck(session: Session, draft: Draft, ctx: WeekCheckContext): CheckLine[] {
  const { monday, today, activityTypes } = ctx;
  const before = ctx.week.filter((s) => inWeek(s.date, monday));
  const writes = changeWrites(session, draft, before, [], activityTypes, ctx.phase, today);
  const after = before.map((s) => {
    const w = writes.filter((x) => x.sessionId === s.id);
    return w.reduce((acc, x) => ({ ...acc, ...x.patch }), s);
  });
  const targets = weekTargets(monday, ctx.original, activityTypes, ctx.phase);
  const lines: CheckLine[] = [];

  const streakBefore = longestHardStreak(before, monday, activityTypes, today);
  const streakAfter = longestHardStreak(after, monday, activityTypes, today);
  if (streakAfter >= 3) lines.push({ kind: 'note', text: `${streakAfter} hard days in a row` });
  else if (streakBefore >= 3) lines.push({ kind: 'ok', text: 'No third hard day in a row' });
  else if (streakAfter === 2 && streakBefore < 2) lines.push({ kind: 'note', text: 'Two hard days back to back' });

  const hardBefore = hardCount(before, activityTypes, today);
  const hardAfter = hardCount(after, activityTypes, today);
  if (hardAfter > targets.hardCap) {
    lines.push({ kind: 'note', text: `${hardAfter} hard sessions, over the cap of ${targets.hardCap}` });
  } else if (hardBefore > targets.hardCap) {
    lines.push({ kind: 'ok', text: `Hard sessions back within the cap of ${targets.hardCap}` });
  } else if (hardAfter !== hardBefore) {
    lines.push({ kind: 'ok', text: `Hard sessions within the cap of ${targets.hardCap}` });
  }

  const minBefore = minutesBy(before, activityTypes, today);
  const minAfter = minutesBy(after, activityTypes, today);
  const touched = new Set<SportBucket>([
    ...(Object.keys(creditedMinutes(session, activityTypes[session.activityTypeId])) as SportBucket[]),
    ...(Object.keys(creditedMinutes(applied(session, draft, activityTypes), activityTypes[draft.activityTypeId])) as SportBucket[]),
  ]);
  for (const b of ['swim', 'bike', 'run', 'strength'] as SportBucket[]) {
    if (!touched.has(b)) continue;
    const delta = Math.round(minAfter[b] - minBefore[b]);
    if (delta === 0) lines.push({ kind: 'ok', text: `${BUCKET_NAME[b]} time unchanged` });
    else lines.push({ kind: 'note', text: `${BUCKET_NAME[b]} time ${delta > 0 ? 'up' : 'down'} ${Math.abs(delta)} min` });
  }

  const own = activityTypes[session.activityTypeId];
  if (own?.sportBucket && isHard(session, own)) {
    const covering = before.find(
      (c) =>
        c.date < session.date &&
        c.status !== 'skipped' &&
        c.sessionType === 'class' &&
        activityTypes[c.activityTypeId]?.isHard &&
        (activityTypes[c.activityTypeId]?.creditMinutes?.[own.sportBucket!] ?? 0) > 0,
    );
    if (covering) lines.push({ kind: 'note', text: `${BUCKET_NAME[own.sportBucket]} intervals already covered by ${covering.title}` });
  }

  if (restDays(after, monday) < targets.restDays && restDays(before, monday) >= targets.restDays) {
    lines.push({ kind: 'note', text: 'No rest day left this week' });
  }

  if (draft.date !== session.date) {
    const there = before.find((s) => s.date === draft.date && s.id !== session.id && s.sessionType !== 'rest');
    if (there) lines.push({ kind: 'note', text: `${weekdayLong(draft.date)} already has ${there.title}` });
  }

  if (draft.skip && session.status !== 'skipped') {
    if (session.isAnchor) {
      const slot = makeUpSlot(session, before, today, activityTypes);
      if (!slot) lines.push({ kind: 'note', text: 'No free slot left this week to make it up' });
      else if (draft.makeUp) lines.push({ kind: 'ok', text: `Made up on ${weekdayLong(slot.date)}, in place of ${slot.title}` });
      else lines.push({ kind: 'note', text: `Not made up; ${weekdayLong(slot.date)} is free for it` });
    } else {
      lines.push({ kind: 'note', text: 'Nothing else in the week changes' });
    }
  }
  return lines;
}

/** Days this week the session can move to: today onwards, not its own day. */
export function moveDays(session: Session, monday: IsoDate, today: IsoDate): IsoDate[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => d >= today && d !== session.date);
}
