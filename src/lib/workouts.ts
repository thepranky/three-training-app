import type { ActivityType, IsoDate, Session, SportBucket, Workout } from '../data/types';
import { toIsoDate } from './dates';

// Apple Health workouts: which sport they count for, and which planned session they complete.
// Brief: "completed workouts from Apple Health are matched to planned sessions by date and sport.
// Anything unmatched shows as an extra session I can assign or keep."

/** Apple Health activity types (HKWorkoutActivityType names) that belong to one sport. */
const SPORT_BY_HEALTH_TYPE: Record<string, SportBucket> = {
  running: 'run',
  cycling: 'bike',
  swimming: 'swim',
  traditionalStrengthTraining: 'strength',
  functionalStrengthTraining: 'strength',
  coreTraining: 'strength',
};

/** The sport an Apple Health workout counts for; null for classes and anything else. */
export function sportForHealthType(healthType: string): SportBucket | null {
  return SPORT_BY_HEALTH_TYPE[healthType] ?? null;
}

/** How a workout reads in a list: "Run", "Ride", "HIIT", or the type in sentence case. */
export function healthTypeLabel(healthType: string): string {
  const named: Record<string, string> = {
    running: 'Run',
    cycling: 'Ride',
    swimming: 'Swim',
    traditionalStrengthTraining: 'Strength',
    functionalStrengthTraining: 'Strength',
    coreTraining: 'Core',
    highIntensityIntervalTraining: 'HIIT',
  };
  if (named[healthType]) return named[healthType];
  const words = healthType.replace(/([A-Z])/g, ' $1').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Text code for a workout in the week list: the sport's code, or OTH. */
export function workoutCode(sport: SportBucket | null): string {
  return sport ? { swim: 'SWM', bike: 'BKE', run: 'RUN', strength: 'STR' }[sport] : 'OTH';
}

/** The calendar day a workout belongs to, in the phone's time zone. */
export function workoutDate(startAt: string): IsoDate {
  return toIsoDate(new Date(startAt));
}

/** A HealthKit quantity in minutes. Durations arrive in seconds unless the unit says otherwise. */
export function toMinutes(q: { quantity: number; unit: string }): number {
  const factor: Record<string, number> = { s: 1 / 60, min: 1, hr: 60, h: 60 };
  return q.quantity * (factor[q.unit] ?? 1 / 60);
}

/** A HealthKit distance in metres, or null for units we don't read. */
export function toMetres(q: { quantity: number; unit: string } | undefined): number | null {
  if (!q) return null;
  // The Health library calls a workout's total distance "meters".
  const factor: Record<string, number> = { m: 1, meters: 1, km: 1000, cm: 0.01, mi: 1609.344, yd: 0.9144 };
  const f = factor[q.unit];
  return f === undefined ? null : q.quantity * f;
}

/** Longer than this is a recording nobody stopped, so it's left out everywhere. */
export const LONGEST_WORKOUT_MIN = 300;

/** How much of the longer of two workouts the other covers, 0 to 1. */
function overlap(a: Workout, b: Workout): number {
  const startA = Date.parse(a.startAt);
  const startB = Date.parse(b.startAt);
  const shared = Math.min(startA + a.durationMin * 60_000, startB + b.durationMin * 60_000) - Math.max(startA, startB);
  const longer = Math.max(a.durationMin, b.durationMin) * 60_000;
  return longer > 0 ? Math.max(0, shared) / longer : 0;
}

/** Which copy to keep: the matched one, then one with a real type, heart rate, a distance, the longest. */
function preferCopy(a: Workout, b: Workout): number {
  const rank = (w: Workout) => [w.matchedSessionId ? 1 : 0, w.healthkitType === 'other' ? 0 : 1, w.avgHr ? 1 : 0, w.distanceM ? 1 : 0, w.durationMin];
  const ra = rank(a);
  const rb = rank(b);
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return rb[i] - ra[i];
  return a.id.localeCompare(b.id);
}

/**
 * The workouts that count. Several apps can save the same workout to Apple Health, so copies
 * that cover the same time (70% or more of the longer) become one, which takes the heart rate
 * or distance it lacks from the others. A distance brings its own duration, so the pace is
 * right. Recordings over five hours are left out. Workouts added by hand are always kept.
 */
export function cleanWorkouts(workouts: Workout[]): Workout[] {
  const kept: Workout[] = workouts.filter((w) => w.manual);
  const synced: Workout[] = [];
  for (const w of workouts.filter((x) => !x.manual && x.durationMin <= LONGEST_WORKOUT_MIN).sort(preferCopy)) {
    const i = synced.findIndex((k) => overlap(k, w) >= 0.7);
    if (i < 0) {
      synced.push(w);
      continue;
    }
    const k = synced[i];
    synced[i] = {
      ...k,
      ...(!k.avgHr && w.avgHr ? { avgHr: w.avgHr, maxHr: w.maxHr } : {}),
      ...(!k.distanceM && w.distanceM && w.sport === k.sport ? { distanceM: w.distanceM, durationMin: w.durationMin } : {}),
    };
  }
  return [...kept, ...synced].sort((a, b) => a.startAt.localeCompare(b.startAt));
}

/** Types with no single sport that a class may be logged as. A walk or a dance isn't one. */
const CLASS_HEALTH_TYPES = ['highIntensityIntervalTraining', 'crossTraining', 'mixedCardio', 'other'];

/**
 * Whether a workout can complete a session. A plain session needs the same sport.
 * A class takes a workout logged as one of the sports it credits (a spin as cycling),
 * or one with no single sport (Barry's logged as HIIT).
 */
export function workoutFits(workout: Pick<Workout, 'sport' | 'healthkitType'>, activity: ActivityType | undefined): 'sport' | 'class' | null {
  if (!activity || activity.code === 'REST') return null;
  if (activity.creditMinutes) {
    if (workout.sport === null) return CLASS_HEALTH_TYPES.includes(workout.healthkitType) ? 'class' : null;
    return workout.sport in activity.creditMinutes ? 'class' : null;
  }
  return activity.sportBucket !== null && activity.sportBucket === workout.sport ? 'sport' : null;
}

export interface Match {
  workoutId: string;
  sessionId: string;
}

/**
 * Pairs unmatched workouts with open sessions on the same day, earliest workout first.
 * Each session takes at most one workout. A same-sport session is preferred over a class,
 * then the plan's order for that day. Sessions already done or skipped are left alone.
 */
export function matchWorkouts(
  workouts: Workout[],
  sessions: Session[],
  activityTypes: Record<string, ActivityType>,
): Match[] {
  const taken = new Set(workouts.map((w) => w.matchedSessionId).filter((id): id is string => !!id));
  const open = sessions.filter((s) => (s.status === 'planned' || s.status === 'suggested') && !taken.has(s.id));
  const matches: Match[] = [];
  const pending = workouts.filter((w) => !w.matchedSessionId).sort((a, b) => a.startAt.localeCompare(b.startAt));
  for (const workout of pending) {
    let best: { session: Session; rank: number } | null = null;
    for (const session of open) {
      if (session.date !== workout.date || taken.has(session.id)) continue;
      const fit = workoutFits(workout, activityTypes[session.activityTypeId]);
      if (!fit) continue;
      const rank = fit === 'sport' ? 0 : 1;
      if (!best || rank < best.rank) best = { session, rank };
    }
    if (best) {
      taken.add(best.session.id);
      matches.push({ workoutId: workout.id, sessionId: best.session.id });
    }
  }
  return matches;
}

/** Sessions on the workout's day that it could be assigned to by hand. */
export function assignableSessions(
  workout: Workout,
  sessions: Session[],
  taken: Set<string>,
): Session[] {
  return sessions.filter(
    (s) => s.date === workout.date && s.sessionType !== 'rest' && s.status !== 'done' && !taken.has(s.id),
  );
}

/** Swims in metres ("1,500 m"); everything else in kilometres ("10.2 km"). */
export function formatDistance(metres: number, sport: SportBucket | null): string {
  if (sport === 'swim') return `${Math.round(metres).toLocaleString('en-GB')} m`;
  return `${(metres / 1000).toFixed(1)} km`;
}

function minSec(totalMin: number): string {
  const whole = Math.floor(totalMin);
  const sec = Math.round((totalMin - whole) * 60);
  return sec === 60 ? `${whole + 1}:00` : `${whole}:${String(sec).padStart(2, '0')}`;
}

/** Pace in the brief's units: min per 100 m for swims, min per km for runs; null otherwise. */
export function formatPace(w: Pick<Workout, 'sport' | 'durationMin' | 'distanceM'>): string | null {
  if (!w.distanceM || w.distanceM <= 0) return null;
  if (w.sport === 'swim') return `${minSec((w.durationMin / w.distanceM) * 100)} per 100 m`;
  if (w.sport === 'run') return `${minSec((w.durationMin / w.distanceM) * 1000)} per km`;
  return null;
}

/** What Apple Health recorded, in reading order: duration, distance, pace, heart rate. */
export function workoutFacts(w: Workout): { label: string; value: string }[] {
  const facts = [{ label: 'Duration', value: `${Math.round(w.durationMin)} min` }];
  if (w.distanceM) facts.push({ label: 'Distance', value: formatDistance(w.distanceM, w.sport) });
  const pace = formatPace(w);
  if (pace) facts.push({ label: 'Pace', value: pace });
  if (w.avgHr) facts.push({ label: 'Average heart rate', value: `${w.avgHr} bpm` });
  if (w.maxHr) facts.push({ label: 'Max heart rate', value: `${w.maxHr} bpm` });
  return facts;
}

/** Local start time, "07:15". */
export function formatStartTime(startAt: string): string {
  const d = new Date(startAt);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Workouts on a day that didn't match a planned session, earliest first. */
export function extrasOn(date: IsoDate, workouts: Workout[]): Workout[] {
  return workouts
    .filter((w) => w.date === date && !w.matchedSessionId)
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
}
