// Apple Health (HealthKit): asking for access and reading workouts. Needs a development
// build; on the web and in Expo Go, Apple Health reads as not available.
import {
  isHealthDataAvailable,
  queryWorkoutSamplesWithAnchor,
  requestAuthorization,
  WorkoutActivityType,
  type WorkoutProxyTyped as WorkoutProxy,
} from '@kingstinct/react-native-healthkit';
import 'expo-sqlite/localStorage/install';
import { Platform } from 'react-native';
import { sportForHealthType, toMetres, toMinutes } from '../lib/workouts';
import type { SportBucket } from './types';

/** Workouts as they're written to the `workout` table. */
export interface ImportedWorkout {
  healthkit_id: string;
  start_at: string;
  sport: SportBucket | null;
  healthkit_type: string;
  duration_min: number;
  distance_m: number | null;
  avg_hr: number | null;
  max_hr: number | null;
}

export interface WorkoutChanges {
  workouts: ImportedWorkout[];
  /** Apple Health ids of workouts deleted there since the last read. */
  deleted: string[];
  /** Pass back next time to read only what changed. */
  anchor: string;
}

/** Brief: on first launch, read the last 8 weeks to seed the predictor. */
export const FIRST_SYNC_WEEKS = 8;

const READ = [
  'HKWorkoutTypeIdentifier',
  'HKQuantityTypeIdentifierHeartRate',
  'HKQuantityTypeIdentifierDistanceSwimming',
  'HKQuantityTypeIdentifierDistanceCycling',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
] as const;

export function healthAvailable(): boolean {
  return Platform.OS === 'ios' && isHealthDataAvailable();
}

/** Shows Apple's permission sheet. Apple doesn't say whether reading was allowed. */
export async function requestHealthAccess(): Promise<void> {
  await requestAuthorization({ toRead: READ });
}

async function heartRate(w: WorkoutProxy): Promise<{ avg: number | null; max: number | null }> {
  try {
    const stats = await w.getStatistic('HKQuantityTypeIdentifierHeartRate', 'count/min');
    const avg = stats?.averageQuantity?.quantity;
    const max = stats?.maximumQuantity?.quantity;
    return { avg: avg ? Math.round(avg) : null, max: max ? Math.round(max) : null };
  } catch {
    return { avg: null, max: null };
  }
}

async function toImported(w: WorkoutProxy): Promise<ImportedWorkout> {
  const healthType = WorkoutActivityType[w.workoutActivityType] ?? `type${w.workoutActivityType}`;
  const hr = await heartRate(w);
  const imported: ImportedWorkout = {
    healthkit_id: w.uuid,
    start_at: new Date(w.startDate).toISOString(),
    sport: sportForHealthType(healthType),
    healthkit_type: healthType,
    duration_min: Math.round(toMinutes(w.duration) * 10) / 10,
    distance_m: (() => {
      const m = toMetres(w.totalDistance);
      return m === null ? null : Math.round(m);
    })(),
    avg_hr: hr.avg,
    max_hr: hr.max,
  };
  w.dispose();
  return imported;
}

/**
 * Workouts added or deleted since `anchor`. With no anchor (the first sync), the last
 * eight weeks.
 */
export async function readWorkoutChanges(anchor: string | null, now = new Date()): Promise<WorkoutChanges> {
  const since = new Date(now);
  since.setDate(since.getDate() - FIRST_SYNC_WEEKS * 7);
  const result = await queryWorkoutSamplesWithAnchor({
    limit: 0,
    ...(anchor ? { anchor } : { filter: { date: { startDate: since } } }),
  });
  const workouts: ImportedWorkout[] = [];
  for (const w of result.workouts) workouts.push(await toImported(w));
  return {
    workouts,
    deleted: result.deletedSamples.map((d) => d.uuid),
    anchor: result.newAnchor,
  };
}
