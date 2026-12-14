// Sample data, shaped like the brief's data model. The app falls back to it when no
// backend is configured (no EXPO_PUBLIC_SUPABASE_URL), and says so on screen.
// The race and phases are the brief's; everything else is placed around today's date.
import { buildBlock } from '../lib/block';
import { presetsFor, purposeFor, titleFor } from '../lib/change';
import { addDays, daysBetween, fromIsoDate, mondayOf, toIsoDate } from '../lib/dates';
import { classLoad, stepsLoad } from '../lib/load';
import { SEASON, SEASON_START } from '../lib/season';
import type {
  ActivityType,
  IsoDate,
  MonthlyGoal,
  Phase,
  Prediction,
  Race,
  LogEntry,
  Recovery,
  Session,
  Workout,
  SessionSteps,
  SessionType,
} from './types';

export const race: Race = {
  name: 'London T100',
  date: '2027-08-22',
  distances: { swimM: 1500, bikeKm: 40, runKm: 10 },
};

const baseTargets = {
  loadPerBucket: { swim: null, bike: null, run: null, strength: null },
  hardSessionCap: null,
  restDays: 1,
};

// Phases as the season sets them (supabase/migrations/20261214000000_season.sql).
export const phases: Phase[] = [
  { name: 'Pre-season', start: '2026-12-01', end: '2026-12-31', weeklyTargets: baseTargets },
  { name: 'Base', start: '2027-01-01', end: '2027-03-28', weeklyTargets: baseTargets },
  { name: 'Break', start: '2027-03-29', end: '2027-04-25', weeklyTargets: baseTargets },
  { name: 'Build', start: '2027-04-26', end: '2027-06-20', weeklyTargets: baseTargets },
  { name: 'Peak', start: '2027-06-21', end: '2027-08-08', weeklyTargets: baseTargets },
  { name: 'Taper', start: '2027-08-09', end: '2027-08-22', weeklyTargets: baseTargets },
];

export const activityTypes: Record<string, ActivityType> = {
  swim: { id: 'swim', name: 'Swim', code: 'SWM', sportBucket: 'swim', creditMinutes: null, isHard: false },
  bike: { id: 'bike', name: 'Bike', code: 'BKE', sportBucket: 'bike', creditMinutes: null, isHard: false },
  run: { id: 'run', name: 'Run', code: 'RUN', sportBucket: 'run', creditMinutes: null, isHard: false },
  gym: { id: 'gym', name: 'Gym strength day', code: 'STR', sportBucket: 'strength', creditMinutes: null, isHard: false },
  barrys: { id: 'barrys', name: "Barry's", code: 'BRY', sportBucket: null, creditMinutes: { run: 25, strength: 25 }, isHard: true },
  spin: { id: 'spin', name: '1Rebel spin', code: 'SPN', sportBucket: 'bike', creditMinutes: { bike: 45 }, isHard: true },
  hyrox: { id: 'hyrox', name: 'Hyrox class', code: 'HYR', sportBucket: null, creditMinutes: { run: 30, strength: 30 }, isHard: true },
  rest: { id: 'rest', name: 'Rest', code: 'REST', sportBucket: null, creditMinutes: null, isHard: false },
};

const tempoRun: SessionSteps = {
  mainLabel: '3 × 8 min tempo',
  blocks: [
    { part: 'warmup', durationMin: 10, effort: 3 },
    { part: 'main', durationMin: 8, effort: 8 },
    { part: 'main', durationMin: 2, effort: 3 },
    { part: 'main', durationMin: 8, effort: 8 },
    { part: 'main', durationMin: 2, effort: 3 },
    { part: 'main', durationMin: 8, effort: 8 },
    { part: 'cooldown', durationMin: 10, effort: 3 },
  ],
};

const enduranceRide: SessionSteps = {
  mainLabel: '55 min steady',
  blocks: [
    { part: 'warmup', durationMin: 10, effort: 3 },
    { part: 'main', durationMin: 55, effort: 6 },
    { part: 'cooldown', durationMin: 10, effort: 3 },
  ],
};

const techniqueSwim: SessionSteps = {
  mainLabel: 'Drills, 8 × 50 m',
  blocks: [
    { part: 'warmup', durationMin: 8, effort: 3 },
    { part: 'main', durationMin: 10, effort: 5 },
    ...Array.from({ length: 8 }, (_, i) => [
      { part: 'main' as const, durationMin: 2, effort: 8 },
      ...(i < 7 ? [{ part: 'main' as const, durationMin: 1, effort: 2 }] : []),
    ]).flat(),
    { part: 'cooldown', durationMin: 6, effort: 3 },
  ],
};

interface DayPlan {
  activityTypeId: string;
  sessionType: SessionType;
  title: string;
  purpose: string;
  steps: SessionSteps | null;
  isAnchor: boolean;
}

// Monday to Sunday, as drawn on the Today design.
const sampleWeek: DayPlan[] = [
  { activityTypeId: 'swim', sessionType: 'technique', title: 'Technique swim', purpose: 'Smoother stroke for less effort.', steps: techniqueSwim, isAnchor: true },
  { activityTypeId: 'barrys', sessionType: 'class', title: "Barry's", purpose: 'Run intervals and strength.', steps: null, isAnchor: false },
  { activityTypeId: 'spin', sessionType: 'class', title: '1Rebel spin', purpose: 'Bike intervals.', steps: null, isAnchor: false },
  { activityTypeId: 'run', sessionType: 'tempo', title: 'Tempo run', purpose: 'Builds the pace you can hold when your legs are tired.', steps: tempoRun, isAnchor: false },
  { activityTypeId: 'rest', sessionType: 'rest', title: 'Rest', purpose: 'Recover.', steps: null, isAnchor: false },
  { activityTypeId: 'swim', sessionType: 'technique', title: 'Technique swim', purpose: 'Smoother stroke for less effort.', steps: techniqueSwim, isAnchor: true },
  { activityTypeId: 'bike', sessionType: 'endurance', title: 'Endurance ride', purpose: 'Aerobic base for the 40 km.', steps: enduranceRide, isAnchor: true },
];

/** The sample week repeated over every day from `from` to `to`; days before today count as done. */
export function sampleSessions(from: IsoDate, to: IsoDate, today: IsoDate): Session[] {
  return Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => {
    const date = addDays(from, i);
    const plan = sampleWeek[(fromIsoDate(date).getDay() + 6) % 7];
    return {
      id: `sample-${date}`,
      date,
      ...plan,
      load: plan.steps ? stepsLoad(plan.steps) : plan.sessionType === 'class' ? classLoad(activityTypes[plan.activityTypeId]) : 0,
      status: plan.sessionType !== 'rest' && date < today ? 'done' : 'planned',
      source: 'generated',
    };
  });
}

const TYPE_ID = { SWM: 'swim', BKE: 'bike', RUN: 'run', STR: 'gym', REST: 'rest' } as const;

/** The sample week until the season starts, then January as it's really planned and nothing after. */
export function samplePlan(from: IsoDate, to: IsoDate, today: IsoDate): Session[] {
  const lastSampleDay = addDays(SEASON_START, -1);
  const before = from < SEASON_START ? sampleSessions(from, to < lastSampleDay ? to : lastSampleDay, today) : [];
  const january = buildBlock(SEASON[0], []).filter((s) => s.date >= from && s.date <= to);
  return [
    ...before,
    ...january.map(({ code, ...s }): Session => ({
      ...s,
      id: `sample-${s.date}`,
      activityTypeId: TYPE_ID[code],
      status: s.sessionType !== 'rest' && s.date < today ? 'done' : 'planned',
      source: 'generated',
    })),
  ];
}

/**
 * Turns a few sessions into tests, as if planned: two swim 400 m tests and two run 5 km tests
 * in the last eight weeks, and a swim test next week.
 */
export function withSampleTests(sessions: Session[], today: IsoDate): Session[] {
  const monday = mondayOf(today);
  // Saturdays are swims and Thursdays are runs in the sample week.
  const swim = [addDays(monday, -51), addDays(monday, -9), addDays(monday, 12)];
  const run = [addDays(monday, -46), addDays(monday, -4)];
  return sessions.map((s) => {
    const leg = swim.includes(s.date) ? 'swim' : run.includes(s.date) ? 'run' : null;
    if (!leg) return s;
    const steps = presetsFor(leg, 'test')[0].steps;
    const activity = activityTypes[leg];
    return {
      ...s,
      activityTypeId: leg,
      sessionType: 'test' as const,
      title: titleFor(activity, 'test'),
      purpose: purposeFor(activity, 'test'),
      steps,
      load: stepsLoad(steps),
      isAnchor: leg === 'swim',
    };
  });
}

/** Test times in minutes, older first: swim 400 m 8:40 then 8:12, run 5 km 27:30 then 26:45. */
const TEST_TIMES = { swim: [8 + 40 / 60, 8 + 12 / 60], run: [27.5, 26.75] };

/**
 * A workout for every session done, a little faster the more recent it is.
 * Ids are `w-` and the session's id.
 */
export function sampleWorkouts(sessions: Session[], today: IsoDate): Workout[] {
  const testsSeen = { swim: 0, run: 0 };
  return sessions
    .filter((s) => s.status === 'done' && s.sessionType !== 'rest')
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((s) => {
      const fitter = 1 + 0.0012 * daysBetween(s.date, today);
      const start = fromIsoDate(s.date);
      start.setHours(7, 0, 0, 0);
      const base = {
        id: `w-${s.id}`,
        healthkitId: `sample-${s.id}`,
        startAt: start.toISOString(),
        date: s.date,
        maxHr: null,
        matchedSessionId: s.id,
        manual: false,
      };
      if (s.sessionType === 'test') {
        const leg = s.activityTypeId as 'swim' | 'run';
        const time = TEST_TIMES[leg][Math.min(testsSeen[leg]++, 1)];
        return {
          ...base,
          sport: leg,
          healthkitType: leg === 'swim' ? 'swimming' : 'running',
          durationMin: time,
          distanceM: leg === 'swim' ? 400 : 5000,
          avgHr: leg === 'swim' ? 158 : 172,
        };
      }
      switch (s.activityTypeId) {
        case 'swim':
          return { ...base, sport: 'swim' as const, healthkitType: 'swimming', durationMin: 47, distanceM: Math.round(1700 / fitter / 10) * 10, avgHr: 132 };
        case 'run':
          return { ...base, sport: 'run' as const, healthkitType: 'running', durationMin: 48, distanceM: Math.round(8600 / fitter), avgHr: 158 };
        case 'bike':
          return { ...base, sport: 'bike' as const, healthkitType: 'cycling', durationMin: 75, distanceM: Math.round(33000 / fitter), avgHr: 138 };
        case 'spin':
          return { ...base, sport: 'bike' as const, healthkitType: 'cycling', durationMin: 45, distanceM: null, avgHr: 151 };
        default:
          return { ...base, sport: null, healthkitType: 'highIntensityIntervalTraining', durationMin: 50, distanceM: null, avgHr: 154 };
      }
    });
}

/** Weekly estimates for the last eight weeks, newest first, coming down as the range narrows. */
export function samplePredictions(now: Date): Prediction[] {
  return Array.from({ length: 8 }, (_, i) => {
    const legs = { swimMin: 40 - i * 0.6, t1Min: 5, bikeMin: 100 - i * 0.9, t2Min: 3, runMin: 64 - i * 0.5 };
    const total = legs.swimMin + legs.t1Min + legs.bikeMin + legs.t2Min + legs.runMin;
    const width = 26 - i * 1.6;
    return {
      timestamp: new Date(now.getTime() - (8 - i) * 7 * 86_400_000).toISOString(),
      legs,
      totalMin: total,
      rangeMin: [total - width, total + width] as [number, number],
    };
  }).reverse();
}

/** Ratings for the last two weeks' workouts, leaving the newest one to rate. */
export function sampleLogs(sessions: Session[], today: IsoDate): LogEntry[] {
  const recent = sessions
    .filter((s) => s.status === 'done' && s.sessionType !== 'rest' && s.date >= addDays(today, -14))
    .sort((a, b) => a.date.localeCompare(b.date));
  const effort: Record<string, number> = { technique: 4, test: 9, tempo: 7, endurance: 5, class: 8 };
  return recent.slice(0, -1).map((s) => ({
    workoutId: `w-${s.id}`,
    sessionId: null,
    effort: effort[s.sessionType] ?? 5,
    note: s.activityTypeId === 'barrys' ? 'Legs heavy after' : '',
  }));
}

export interface SampleData {
  today: IsoDate;
  race: Race;
  phases: Phase[];
  activityTypes: Record<string, ActivityType>;
  sessions: Session[];
  monthlyGoal: MonthlyGoal;
  recovery: Recovery[];
  prediction: Prediction;
  previousPrediction: Prediction;
}

export function buildSampleData(now: Date = new Date()): SampleData {
  const today = toIsoDate(now);
  const recoveryPcts = [58, 64, 45, 70, 66, 60, 72];
  return {
    today,
    race,
    phases,
    activityTypes,
    sessions: sampleSessions(addDays(today, -6), addDays(today, 13), today),
    monthlyGoal: {
      id: 'sample-goal',
      month: `${today.slice(0, 7)}-01`,
      kind: 'distance',
      sport: 'swim',
      description: '1,500 m non-stop swim',
      target: 1500,
      currentBest: 1100,
    },
    recovery: recoveryPcts.map((pct, i) => ({
      date: addDays(today, i - 6),
      recoveryPct: pct,
      hrvMs: 68,
      restingHr: 52,
      sleepMin: 440,
      strain: 11.2,
    })),
    prediction: {
      timestamp: now.toISOString(),
      legs: { swimMin: 35, t1Min: 4, bikeMin: 82, t2Min: 2, runMin: 62 },
      totalMin: 185,
      rangeMin: [170, 205],
    },
    previousPrediction: {
      timestamp: new Date(now.getTime() - 7 * 86_400_000).toISOString(),
      legs: { swimMin: 36, t1Min: 4, bikeMin: 84, t2Min: 2, runMin: 63 },
      totalMin: 189,
      rangeMin: [172, 210],
    },
  };
}

export { phaseOn } from '../lib/plan';
