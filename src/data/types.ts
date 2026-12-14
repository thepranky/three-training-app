// Types for the brief's first-draft data model, as the app uses them. The database rows
// (supabase/migrations) are mapped to these in rows.ts.

export type SportBucket = 'swim' | 'bike' | 'run' | 'strength';

export type SessionType =
  | 'easy'
  | 'endurance'
  | 'tempo'
  | 'intervals'
  | 'long'
  | 'technique'
  | 'brick'
  | 'strength'
  | 'class'
  | 'rest'
  /** A timed swim 400 m, bike 20 km or run 5 km, for the predictor. */
  | 'test';

export type SessionStatus = 'suggested' | 'planned' | 'done' | 'skipped';
export type SessionSource = 'generated' | 'me' | 'claude';

/** ISO calendar date, e.g. "2026-12-03". */
export type IsoDate = string;

export interface Race {
  name: string;
  date: IsoDate;
  distances: { swimM: number; bikeKm: number; runKm: number };
}

/** Targets stay empty (null) until the plan itself is designed. */
export interface WeeklyTargets {
  loadPerBucket: Record<SportBucket, number | null>;
  hardSessionCap: number | null;
  restDays: number;
}

export interface Phase {
  name: string;
  start: IsoDate;
  end: IsoDate;
  weeklyTargets: WeeklyTargets;
}

export interface MonthlyGoal {
  id: string;
  /** First day of the month. */
  month: IsoDate;
  kind: 'distance' | 'time' | 'pace' | 'count';
  sport: SportBucket;
  /** How the goal reads in sentence case, e.g. "1,500 m non-stop swim". */
  description: string;
  target: number;
  /** Empty until something counts towards the goal. */
  currentBest: number | null;
}

export interface ActivityType {
  id: string;
  name: string;
  /** Text code shown in the week strip: SWM, BKE, RUN, STR, BRY, SPN, REST. */
  code: string;
  /** The sport a plain session belongs to; null for multi-bucket classes and rest. */
  sportBucket: SportBucket | null;
  /** Classes only: minutes of one class credited to each bucket. */
  creditMinutes: Partial<Record<SportBucket, number>> | null;
  isHard: boolean;
}

/** One block of a session, in order. Effort is out of 10. */
export interface Step {
  part: 'warmup' | 'main' | 'cooldown';
  durationMin: number;
  effort: number;
}

export interface SessionSteps {
  /** How the main set reads under the workout shape, e.g. "3 × 8 min tempo". */
  mainLabel: string;
  blocks: Step[];
}

export interface Session {
  id: string;
  date: IsoDate;
  activityTypeId: string;
  sessionType: SessionType;
  title: string;
  purpose: string;
  steps: SessionSteps | null;
  load: number;
  isAnchor: boolean;
  status: SessionStatus;
  source: SessionSource;
}

/** A completed workout from Apple Health. */
export interface Workout {
  id: string;
  /** Apple Health's id, so a re-import doesn't duplicate it. */
  healthkitId: string;
  /** ISO timestamp. */
  startAt: string;
  /** The day it was done, in the phone's time zone. */
  date: IsoDate;
  /** Null for classes and anything without a single sport. */
  sport: SportBucket | null;
  /** Apple Health's activity type, e.g. "running", "highIntensityIntervalTraining". */
  healthkitType: string;
  durationMin: number;
  distanceM: number | null;
  avgHr: number | null;
  maxHr: number | null;
  matchedSessionId: string | null;
  /** Added by hand in the Log, not from Apple Health. */
  manual: boolean;
}

/** How a workout felt, or why a session was skipped (brief: Log). */
export interface LogEntry {
  workoutId: string | null;
  sessionId: string | null;
  /** RPE 1 to 10; empty for a skip. */
  effort: number | null;
  note: string;
}

/** A change Claude made through the connector, which can be undone (brief: "one-tap undo in the app"). */
export interface ClaudeChange {
  id: string;
  /** "Moved Tempo run from Thu 3 Dec to Fri 4 Dec" */
  summary: string;
  createdAt: string;
  undone: boolean;
}

/** One day from WHOOP. Any reading can be missing. */
export interface Recovery {
  date: IsoDate;
  recoveryPct: number | null;
  hrvMs: number | null;
  restingHr: number | null;
  sleepMin: number | null;
  /** WHOOP day strain, 0 to 21. */
  strain: number | null;
}

export interface Prediction {
  timestamp: string;
  legs: { swimMin: number; t1Min: number; bikeMin: number; t2Min: number; runMin: number };
  totalMin: number;
  rangeMin: [number, number];
}
