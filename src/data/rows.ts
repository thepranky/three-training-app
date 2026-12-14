// Database rows (supabase/migrations) and how they map to the app's types.
// PostgREST returns Postgres `numeric` as a number and `date` as "YYYY-MM-DD".
import type { PredictorSettings } from '../lib/predictor';
import type {
  ActivityType,
  LogEntry,
  MonthlyGoal,
  Phase,
  Prediction,
  Race,
  Recovery,
  Session,
  SessionSteps,
  SportBucket,
  Workout,
} from './types';
import { workoutDate } from '../lib/workouts';

export interface RaceRow {
  id: string;
  name: string;
  date: string;
  swim_m: number;
  bike_km: number;
  run_km: number;
}

export interface PhaseRow {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  load_swim: number | null;
  load_bike: number | null;
  load_run: number | null;
  load_strength: number | null;
  hard_session_cap: number | null;
  rest_days: number;
}

export interface MonthlyGoalRow {
  id: string;
  month: string;
  kind: MonthlyGoal['kind'];
  sport: SportBucket;
  description: string;
  target: number;
  current_best: number | null;
}

export interface ActivityTypeRow {
  id: string;
  name: string;
  code: string;
  sport_bucket: SportBucket | null;
  credit_minutes: Partial<Record<SportBucket, number>> | null;
  is_hard: boolean;
}

export interface SessionRow {
  id: string;
  date: string;
  activity_type_id: string;
  session_type: Session['sessionType'];
  title: string;
  purpose: string;
  steps: SessionSteps | null;
  load: number;
  is_anchor: boolean;
  status: Session['status'];
  source: Session['source'];
}

export interface RecoveryRow {
  date: string;
  recovery_pct: number | null;
  hrv_ms: number | null;
  resting_hr: number | null;
  sleep_min: number | null;
  strain: number | string | null;
}

export interface PredictionRow {
  created_at: string;
  swim_min: number;
  t1_min: number;
  bike_min: number;
  t2_min: number;
  run_min: number;
  total_min: number;
  range_low_min: number;
  range_high_min: number;
}

export interface WorkoutRow {
  id: string;
  healthkit_id: string;
  start_at: string;
  sport: SportBucket | null;
  healthkit_type: string;
  duration_min: number;
  distance_m: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  matched_session_id: string | null;
  manual: boolean;
}

export interface LogRow {
  workout_id: string | null;
  session_id: string | null;
  effort: number | null;
  note: string;
}

export interface PredictorSettingsRow {
  t1_min: number | string;
  t2_min: number | string;
  run_fatigue: number | string;
  swim_per_100m_s: number | string | null;
  bike_kmh: number | string | null;
  run_per_km_s: number | string | null;
}

/** Columns each query selects, so the rows match the types above. */
export const COLUMNS = {
  race: 'id, name, date, swim_m, bike_km, run_km',
  phase: 'id, name, start_date, end_date, load_swim, load_bike, load_run, load_strength, hard_session_cap, rest_days',
  monthly_goal: 'id, month, kind, sport, description, target, current_best',
  activity_type: 'id, name, code, sport_bucket, credit_minutes, is_hard',
  session: 'id, date, activity_type_id, session_type, title, purpose, steps, load, is_anchor, status, source',
  recovery: 'date, recovery_pct, hrv_ms, resting_hr, sleep_min, strain',
  workout:
    'id, healthkit_id, start_at, sport, healthkit_type, duration_min, distance_m, avg_hr, max_hr, matched_session_id, manual',
  log: 'workout_id, session_id, effort, note',
  predictor_settings: 't1_min, t2_min, run_fatigue, swim_per_100m_s, bike_kmh, run_per_km_s',
  prediction:
    'created_at, swim_min, t1_min, bike_min, t2_min, run_min, total_min, range_low_min, range_high_min',
} as const;

/** Postgres numerics can arrive as strings; everything numeric goes through this. */
function num(v: number | string): number {
  return typeof v === 'number' ? v : Number(v);
}

function numOrNull(v: number | string | null): number | null {
  return v === null ? null : num(v);
}

export function toRace(r: RaceRow): Race {
  return {
    name: r.name,
    date: r.date,
    distances: { swimM: num(r.swim_m), bikeKm: num(r.bike_km), runKm: num(r.run_km) },
  };
}

export function toPhase(r: PhaseRow): Phase {
  return {
    name: r.name,
    start: r.start_date,
    end: r.end_date,
    weeklyTargets: {
      loadPerBucket: {
        swim: numOrNull(r.load_swim),
        bike: numOrNull(r.load_bike),
        run: numOrNull(r.load_run),
        strength: numOrNull(r.load_strength),
      },
      hardSessionCap: r.hard_session_cap,
      restDays: r.rest_days,
    },
  };
}

export function toMonthlyGoal(r: MonthlyGoalRow): MonthlyGoal {
  return {
    id: r.id,
    month: r.month,
    kind: r.kind,
    sport: r.sport,
    description: r.description,
    target: num(r.target),
    currentBest: numOrNull(r.current_best),
  };
}

export function toActivityType(r: ActivityTypeRow): ActivityType {
  return {
    id: r.id,
    name: r.name,
    code: r.code,
    sportBucket: r.sport_bucket,
    creditMinutes: r.credit_minutes,
    isHard: r.is_hard,
  };
}

export function toSession(r: SessionRow): Session {
  return {
    id: r.id,
    date: r.date,
    activityTypeId: r.activity_type_id,
    sessionType: r.session_type,
    title: r.title,
    purpose: r.purpose,
    steps: r.steps,
    load: num(r.load),
    isAnchor: r.is_anchor,
    status: r.status,
    source: r.source,
  };
}

export function toRecovery(r: RecoveryRow): Recovery {
  return {
    date: r.date,
    recoveryPct: r.recovery_pct,
    hrvMs: numOrNull(r.hrv_ms),
    restingHr: r.resting_hr,
    sleepMin: r.sleep_min,
    strain: numOrNull(r.strain),
  };
}

export function toPrediction(r: PredictionRow): Prediction {
  return {
    timestamp: r.created_at,
    legs: {
      swimMin: num(r.swim_min),
      t1Min: num(r.t1_min),
      bikeMin: num(r.bike_min),
      t2Min: num(r.t2_min),
      runMin: num(r.run_min),
    },
    totalMin: num(r.total_min),
    rangeMin: [num(r.range_low_min), num(r.range_high_min)],
  };
}

export function toWorkout(r: WorkoutRow): Workout {
  return {
    id: r.id,
    healthkitId: r.healthkit_id,
    startAt: r.start_at,
    date: workoutDate(r.start_at),
    sport: r.sport,
    healthkitType: r.healthkit_type,
    durationMin: num(r.duration_min),
    distanceM: numOrNull(r.distance_m),
    avgHr: r.avg_hr,
    maxHr: r.max_hr,
    matchedSessionId: r.matched_session_id,
    manual: r.manual ?? false,
  };
}

export function toLogEntry(r: LogRow): LogEntry {
  return { workoutId: r.workout_id, sessionId: r.session_id, effort: r.effort, note: r.note };
}

export function toPredictorSettings(r: PredictorSettingsRow): PredictorSettings {
  return {
    t1Min: num(r.t1_min),
    t2Min: num(r.t2_min),
    runFatigue: num(r.run_fatigue),
    manual: {
      swimPer100mS: numOrNull(r.swim_per_100m_s),
      bikeKmh: numOrNull(r.bike_kmh),
      runPerKmS: numOrNull(r.run_per_km_s),
    },
  };
}

export function predictorSettingsRow(s: PredictorSettings): PredictorSettingsRow {
  return {
    t1_min: s.t1Min,
    t2_min: s.t2Min,
    run_fatigue: s.runFatigue,
    swim_per_100m_s: s.manual.swimPer100mS,
    bike_kmh: s.manual.bikeKmh,
    run_per_km_s: s.manual.runPerKmS,
  };
}
