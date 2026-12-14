// Keeps the backend's `workout` table in step with Apple Health and matches new workouts
// to planned sessions. Runs when Apple Health is connected and each time the app opens.
import 'expo-sqlite/localStorage/install';
import { addDays, toIsoDate } from '../lib/dates';
import { cleanWorkouts, matchWorkouts } from '../lib/workouts';
import { supabase } from './backend';
import { notifyDataChanged } from './events';
import { refreshProgress } from './progress';
import { FIRST_SYNC_WEEKS, healthAvailable, readWorkoutChanges, requestHealthAccess } from './health';
import {
  COLUMNS,
  toActivityType,
  toSession,
  toWorkout,
  type ActivityTypeRow,
  type SessionRow,
  type WorkoutRow,
} from './rows';

interface HealthState {
  connected: boolean;
  /** HealthKit anchor from the last successful sync. */
  anchor: string | null;
  lastSyncAt: string | null;
  /** The IMPORT_VERSION that read them. */
  version: number;
}

/** Raise this when a workout is read differently, so the next sync reads the eight weeks again. */
const IMPORT_VERSION = 2;

const EMPTY: HealthState = { connected: false, anchor: null, lastSyncAt: null, version: 1 };

function key(userId: string) {
  return `health:${userId}`;
}

export function readHealthState(userId: string): HealthState {
  try {
    const raw = localStorage.getItem(key(userId));
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<HealthState>) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

function writeHealthState(userId: string, state: HealthState) {
  try {
    localStorage.setItem(key(userId), JSON.stringify(state));
  } catch {
    // Losing this only means the next sync re-reads eight weeks; the same workouts are saved over.
  }
}

async function currentUserId(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

/** Marks a session done by a workout. The session's change is logged by the database. */
export async function assignWorkout(workoutId: string, sessionId: string): Promise<void> {
  if (!supabase) return;
  check(await supabase.from('workout').update({ matched_session_id: sessionId }).eq('id', workoutId));
  check(await supabase.from('session').update({ status: 'done' }).eq('id', sessionId));
  notifyDataChanged();
  // A test or key session done by hand can move the prediction.
  await refreshProgress();
}

/** Matches every unmatched workout from the last eight weeks against open sessions. */
async function matchRecent(now: Date): Promise<number> {
  if (!supabase) return 0;
  const from = addDays(toIsoDate(now), -FIRST_SYNC_WEEKS * 7);
  const since = new Date(now);
  since.setDate(since.getDate() - FIRST_SYNC_WEEKS * 7 - 1);
  const [workoutRows, sessionRows, typeRows] = await Promise.all([
    supabase.from('workout').select(COLUMNS.workout).gte('start_at', since.toISOString()),
    supabase.from('session').select(COLUMNS.session).gte('date', from).lte('date', toIsoDate(now)),
    supabase.from('activity_type').select(COLUMNS.activity_type),
  ]);
  const workouts = cleanWorkouts((check(workoutRows) as WorkoutRow[]).map(toWorkout));
  const sessions = (check(sessionRows) as SessionRow[]).map(toSession);
  const types = Object.fromEntries((check(typeRows) as ActivityTypeRow[]).map(toActivityType).map((a) => [a.id, a]));
  const matches = matchWorkouts(workouts, sessions, types);
  for (const m of matches) {
    check(await supabase.from('workout').update({ matched_session_id: m.sessionId }).eq('id', m.workoutId));
    check(await supabase.from('session').update({ status: 'done' }).eq('id', m.sessionId));
  }
  return matches.length;
}

let running: Promise<SyncResult> | null = null;

export interface SyncResult {
  imported: number;
  matched: number;
}

/** Reads new workouts from Apple Health, saves them and matches them. One sync at a time. */
export function syncHealth(now = new Date()): Promise<SyncResult> {
  running ??= (async () => {
    try {
      const userId = await currentUserId();
      if (!supabase || !userId || !healthAvailable()) return { imported: 0, matched: 0 };
      const state = readHealthState(userId);
      if (!state.connected) return { imported: 0, matched: 0 };

      const changes = await readWorkoutChanges(state.version === IMPORT_VERSION ? state.anchor : null, now);
      if (changes.workouts.length) {
        check(
          await supabase
            .from('workout')
            .upsert(changes.workouts, { onConflict: 'user_id,healthkit_id' }),
        );
      }
      if (changes.deleted.length) {
        // A workout deleted in Apple Health no longer completes its session.
        const gone = check(
          await supabase.from('workout').select('matched_session_id').in('healthkit_id', changes.deleted),
        ) as { matched_session_id: string | null }[];
        check(await supabase.from('workout').delete().in('healthkit_id', changes.deleted));
        const reopened = gone.map((g) => g.matched_session_id).filter((id): id is string => !!id);
        if (reopened.length) {
          check(await supabase.from('session').update({ status: 'planned' }).in('id', reopened).eq('status', 'done'));
        }
      }
      const matched = await matchRecent(now);
      // Save the anchor only once everything above is stored, so a failed sync is retried.
      writeHealthState(userId, { connected: true, anchor: changes.anchor, lastSyncAt: now.toISOString(), version: IMPORT_VERSION });
      if (changes.workouts.length || changes.deleted.length || matched) notifyDataChanged();
      return { imported: changes.workouts.length, matched };
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Asks for Apple Health access, then runs the first sync of the last eight weeks. */
export async function connectHealth(): Promise<SyncResult> {
  const userId = await currentUserId();
  if (!userId) throw new Error('Sign in first.');
  if (!healthAvailable()) throw new Error('Apple Health isn’t available on this device.');
  await requestHealthAccess();
  writeHealthState(userId, { ...readHealthState(userId), connected: true });
  return syncHealth();
}

/** Whether this user has connected Apple Health on this phone. */
export async function healthConnected(): Promise<boolean> {
  const userId = await currentUserId();
  return !!userId && readHealthState(userId).connected;
}
