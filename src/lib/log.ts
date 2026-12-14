// What the Log screen lists (canvas: "Log"): the latest workout to rate, then recent activity
// tagged On plan, Class, Extra or Skipped.
import type { ActivityType, LogEntry, Session, SportBucket, Workout } from '../data/types';
import { formatDistance, healthTypeLabel } from './workouts';

export type LogTag = 'On plan' | 'Class' | 'Extra' | 'Skipped';

export interface LogItem {
  key: string;
  kind: 'workout' | 'skipped';
  /** The workout's id, or the skipped session's. */
  id: string;
  date: string;
  /** For ordering on the same day. */
  sortKey: string;
  title: string;
  detail: string;
  tag: LogTag;
}

/** How a workout reads: its session's title once matched, otherwise its Apple Health type. */
export function workoutTitle(w: Workout, session: Session | undefined): string {
  return session?.title ?? healthTypeLabel(w.healthkitType);
}

/** What a session counted as: a class by its credit profile ("Run 30 min, strength 20 min"), otherwise its title. */
export function countedAs(session: Session, activity: ActivityType | undefined): string {
  if (!activity?.creditMinutes) return session.title;
  const parts = (Object.entries(activity.creditMinutes) as [SportBucket, number][])
    .filter(([, m]) => m > 0)
    .map(([b, m], i) => `${i === 0 ? b.charAt(0).toUpperCase() + b.slice(1) : b} ${m} min`);
  return parts.join(', ') || session.title;
}

function tagFor(w: Workout, session: Session | undefined, activityTypes: Record<string, ActivityType>): LogTag {
  if (!session) return 'Extra';
  return activityTypes[session.activityTypeId]?.creditMinutes ? 'Class' : 'On plan';
}

/** "40 min, 1,650 m, effort 4"; a manual workout says so. */
function detailFor(w: Workout, log: LogEntry | undefined): string {
  const parts = [`${Math.round(w.durationMin)} min`];
  if (w.distanceM) parts.push(formatDistance(w.distanceM, w.sport));
  if (log?.effort) parts.push(`effort ${log.effort}`);
  if (w.manual) parts.push('added by hand');
  return parts.join(', ');
}

/** Workouts and skipped sessions, newest first. */
export function logItems(
  workouts: Workout[],
  sessions: Session[],
  activityTypes: Record<string, ActivityType>,
  logs: LogEntry[],
): LogItem[] {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const items: LogItem[] = workouts.map((w) => {
    const session = w.matchedSessionId ? byId.get(w.matchedSessionId) : undefined;
    return {
      key: `w:${w.id}`,
      kind: 'workout',
      id: w.id,
      date: w.date,
      sortKey: w.startAt,
      title: workoutTitle(w, session),
      detail: detailFor(w, logs.find((l) => l.workoutId === w.id)),
      tag: tagFor(w, session, activityTypes),
    };
  });
  for (const s of sessions.filter((x) => x.status === 'skipped')) {
    const note = logs.find((l) => l.sessionId === s.id)?.note;
    items.push({
      key: `s:${s.id}`,
      kind: 'skipped',
      id: s.id,
      date: s.date,
      sortKey: `${s.date}T00:00`,
      title: s.title,
      detail: note ? note : 'Add why it was skipped',
      tag: 'Skipped',
    });
  }
  return items.sort((a, b) => b.date.localeCompare(a.date) || b.sortKey.localeCompare(a.sortKey));
}
