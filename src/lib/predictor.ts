// The finish-time predictor (brief, "Finish-time predictor"), as plain code.
//
//   Swim:  pace per 100 m, from a timed 400 m test or recent pool swims
//   Bike:  sustainable speed, from recent rides of 20 km or more
//   Run:   pace per km from recent 5 km or 10 km efforts, times a fatigue factor for
//          running off the bike
//   T1/T2: fixed allowances, lowered by hand as they're practised
//
// Each effort is scaled to the race distance with Riegel's formula (t2 = t1 × (d2 / d1)^1.06).
// The range narrows as data builds up: a test is trusted most, a manual estimate least.
import type { ActivityType, IsoDate, Prediction, Race, Session, Workout } from '../data/types';
import { addDays } from './dates';

export type Leg = 'swim' | 'bike' | 'run';
export const LEGS: Leg[] = ['swim', 'bike', 'run'];

export interface PredictorSettings {
  t1Min: number;
  t2Min: number;
  /** Running off the bike: 1.08 means 8% slower than open running. */
  runFatigue: number;
  /** Used only for a leg with no recent data. */
  manual: { swimPer100mS: number | null; bikeKmh: number | null; runPerKmS: number | null };
}

export const DEFAULT_SETTINGS: PredictorSettings = {
  t1Min: 5,
  t2Min: 3,
  runFatigue: 1.08,
  manual: { swimPer100mS: null, bikeKmh: null, runPerKmS: null },
};

/** Workouts from the last eight weeks count, as the onboarding sync reads. */
export const WINDOW_DAYS = 56;

/** The shortest effort that says something about race pace. */
export const MIN_DISTANCE_M: Record<Leg, number> = { swim: 400, bike: 20_000, run: 5_000 };

/** Test distances: a timed 400 m swim, a 20 km ride and a 5 km run. */
export const TEST_DISTANCE_M: Record<Leg, number> = { swim: 400, bike: 20_000, run: 5_000 };

/** GPS and pool counts are rarely exact, so a 4.9 km run still counts as a 5 km effort. */
const DISTANCE_SLACK = 0.97;
const RIEGEL = 1.06;

/** How sure each estimate is, as a fraction either side. */
const SPREAD = { test: 0.04, workouts3: 0.05, workouts2: 0.07, workouts1: 0.09, manual: 0.15 } as const;

/** Time for `toM`, from `minutes` over `fromM`. */
export function riegel(minutes: number, fromM: number, toM: number): number {
  return minutes * Math.pow(toM / fromM, RIEGEL);
}

export function raceDistanceM(race: Race, leg: Leg): number {
  return leg === 'swim' ? race.distances.swimM : leg === 'bike' ? race.distances.bikeKm * 1000 : race.distances.runKm * 1000;
}

/** The leg a session is for, by its activity's sport; null for classes, strength and rest. */
export function legOf(activityTypes: Record<string, ActivityType>) {
  return (s: Session): Leg | null => {
    const sport = activityTypes[s.activityTypeId]?.sportBucket;
    return sport === 'swim' || sport === 'bike' || sport === 'run' ? sport : null;
  };
}

/** A test session done, with its time over the test distance. */
export interface TestResult {
  leg: Leg;
  date: IsoDate;
  sessionId: string;
  /** Minutes over TEST_DISTANCE_M. */
  timeMin: number;
}

/**
 * Test results from test sessions completed by a workout. A workout that went a little long
 * or short is scaled to the test distance.
 */
export function testResults(sessions: Session[], workouts: Workout[], legOf: (s: Session) => Leg | null): TestResult[] {
  const byId = new Map(workouts.filter((w) => w.matchedSessionId).map((w) => [w.matchedSessionId, w]));
  const out: TestResult[] = [];
  for (const s of sessions) {
    if (s.sessionType !== 'test' || s.status !== 'done') continue;
    const leg = legOf(s);
    const w = byId.get(s.id);
    if (!leg || !w || w.durationMin <= 0) continue;
    const timeMin = w.distanceM ? riegel(w.durationMin, w.distanceM, TEST_DISTANCE_M[leg]) : w.durationMin;
    out.push({ leg, date: s.date, sessionId: s.id, timeMin });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export type EstimateSource = 'test' | 'workouts' | 'manual';

export interface LegEstimate {
  minutes: number;
  source: EstimateSource;
  /** Workouts behind it (1 for a test, 0 for a manual estimate). */
  count: number;
  /** Fraction either side. */
  spread: number;
  /** The date of the newest effort it uses. */
  latest: IsoDate | null;
}

/** One leg's estimate: the newest test, else the best recent efforts, else the manual estimate. */
export function legEstimate(
  leg: Leg,
  race: Race,
  workouts: Workout[],
  tests: TestResult[],
  settings: PredictorSettings,
  today: IsoDate,
): LegEstimate | null {
  const since = addDays(today, -WINDOW_DAYS);
  const distance = raceDistanceM(race, leg);
  const fatigue = leg === 'run' ? settings.runFatigue : 1;

  const test = tests.filter((t) => t.leg === leg && t.date >= since && t.date <= today).at(-1);
  if (test) {
    return {
      minutes: riegel(test.timeMin, TEST_DISTANCE_M[leg], distance) * fatigue,
      source: 'test',
      count: 1,
      spread: SPREAD.test,
      latest: test.date,
    };
  }

  const efforts = workouts
    .filter(
      (w) =>
        w.sport === leg &&
        w.date >= since &&
        w.date <= today &&
        w.durationMin > 0 &&
        (w.distanceM ?? 0) >= MIN_DISTANCE_M[leg] * DISTANCE_SLACK,
    )
    .map((w) => ({ date: w.date, minutes: riegel(w.durationMin, w.distanceM as number, distance) }))
    .sort((a, b) => a.minutes - b.minutes)
    .slice(0, 3);
  if (efforts.length) {
    const mean = efforts.reduce((sum, e) => sum + e.minutes, 0) / efforts.length;
    return {
      minutes: mean * fatigue,
      source: 'workouts',
      count: efforts.length,
      spread: efforts.length >= 3 ? SPREAD.workouts3 : efforts.length === 2 ? SPREAD.workouts2 : SPREAD.workouts1,
      latest: efforts.map((e) => e.date).sort().at(-1) ?? null,
    };
  }

  const manual = manualMinutes(leg, distance, settings);
  return manual === null ? null : { minutes: manual * fatigue, source: 'manual', count: 0, spread: SPREAD.manual, latest: null };
}

function manualMinutes(leg: Leg, distanceM: number, settings: PredictorSettings): number | null {
  const m = settings.manual;
  if (leg === 'swim') return m.swimPer100mS ? (m.swimPer100mS * distanceM) / 100 / 60 : null;
  if (leg === 'bike') return m.bikeKmh ? (distanceM / 1000 / m.bikeKmh) * 60 : null;
  return m.runPerKmS ? (m.runPerKmS * distanceM) / 1000 / 60 : null;
}

export interface PredictorResult {
  legs: Record<Leg, LegEstimate | null>;
  /** Empty when a leg has neither data nor a manual estimate. */
  prediction: Omit<Prediction, 'timestamp'> | null;
  /** Legs with nothing to go on: ask for an estimate or a test. */
  missing: Leg[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function predict(
  race: Race,
  workouts: Workout[],
  tests: TestResult[],
  settings: PredictorSettings,
  today: IsoDate,
): PredictorResult {
  const legs = {
    swim: legEstimate('swim', race, workouts, tests, settings, today),
    bike: legEstimate('bike', race, workouts, tests, settings, today),
    run: legEstimate('run', race, workouts, tests, settings, today),
  };
  const missing = LEGS.filter((l) => !legs[l]);
  if (missing.length) return { legs, prediction: null, missing };
  const { swim, bike, run } = legs as Record<Leg, LegEstimate>;
  const total = swim.minutes + bike.minutes + run.minutes + settings.t1Min + settings.t2Min;
  const width = swim.minutes * swim.spread + bike.minutes * bike.spread + run.minutes * run.spread;
  return {
    legs,
    missing,
    prediction: {
      legs: {
        swimMin: round1(swim.minutes),
        t1Min: settings.t1Min,
        bikeMin: round1(bike.minutes),
        t2Min: settings.t2Min,
        runMin: round1(run.minutes),
      },
      totalMin: round1(total),
      rangeMin: [round1(total - width), round1(total + width)],
    },
  };
}

/** Save a new estimate only when something moved by half a minute or more. */
export function changedEnough(latest: Prediction | undefined, next: Omit<Prediction, 'timestamp'>): boolean {
  if (!latest) return true;
  const a = latest.legs;
  const b = next.legs;
  const diffs = [
    a.swimMin - b.swimMin,
    a.t1Min - b.t1Min,
    a.bikeMin - b.bikeMin,
    a.t2Min - b.t2Min,
    a.runMin - b.runMin,
    latest.rangeMin[0] - next.rangeMin[0],
    latest.rangeMin[1] - next.rangeMin[1],
  ];
  return diffs.some((d) => Math.abs(d) >= 0.5);
}

/**
 * Typical age-group shares of an Olympic-distance time, without transitions: swim 25 min,
 * bike 70 min, run 50 min. The leg furthest over its share costs the most time.
 */
const TYPICAL_SHARE: Record<Leg, number> = { swim: 25 / 145, bike: 70 / 145, run: 50 / 145 };

/** The leg with the most to gain (brief: "Show which leg costs the most time"). */
export function mostToGain(p: Pick<Prediction, 'legs'>): Leg {
  const minutes: Record<Leg, number> = { swim: p.legs.swimMin, bike: p.legs.bikeMin, run: p.legs.runMin };
  const total = minutes.swim + minutes.bike + minutes.run;
  return LEGS.reduce((worst, leg) =>
    minutes[leg] / (TYPICAL_SHARE[leg] * total) > minutes[worst] / (TYPICAL_SHARE[worst] * total) ? leg : worst,
  );
}

/** "38′" under an hour, "1:25" from an hour. */
export function formatLegTime(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m}′`;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

/** Seconds as "m:ss": 492 → "8:12". */
export function formatClock(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
