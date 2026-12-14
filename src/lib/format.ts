import { formatDayShort, toIsoDate } from './dates';
// Display formats from the brand book: metric, `min` for durations, `3:05` for race times.

/** 185 → "3:05" */
export function formatRaceTime(totalMin: number): string {
  const rounded = Math.round(totalMin);
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

/** 440 → "7h 20m" */
export function formatSleep(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/** 48 → "48 min" */
export function formatDuration(minutes: number): string {
  return `${Math.round(minutes)} min`;
}

/** Whole percentage of a goal, capped at 100. */
export function goalPercent(currentBest: number | null, target: number): number {
  if (currentBest === null || target <= 0) return 0;
  return Math.min(100, Math.floor((currentBest / target) * 100));
}

/** Change in predicted time since last week, e.g. -4 → "↓ 4 min", 2 → "↑ 2 min". */
export function formatWeeklyChange(deltaMin: number): string {
  const rounded = Math.round(deltaMin);
  if (rounded === 0) return 'No change';
  return `${rounded < 0 ? '↓' : '↑'} ${Math.abs(rounded)} min`;
}

/** When a cached copy was saved: "08:14" today, otherwise "Tue 1 Dec 08:14". */
export function formatSavedAt(isoTimestamp: string, now: Date = new Date()): string {
  const d = new Date(isoTimestamp);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = toIsoDate(d);
  return day === toIsoDate(now) ? time : `${formatDayShort(day)} ${time}`;
}

/** A goal's number in its own unit: metres for swims, km for rides and runs, m:ss for times and paces. */
export function formatGoalValue(kind: 'distance' | 'time' | 'pace' | 'count', sport: string, value: number): string {
  if (kind === 'distance') {
    if (sport === 'swim') return `${Math.round(value).toLocaleString('en-GB')} m`;
    return `${Number((value / 1000).toFixed(1))} km`;
  }
  if (kind === 'time' || kind === 'pace') {
    const s = Math.round(value);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  return String(value);
}

/** Lower is better for times and paces; higher for distances and counts. */
export function goalMet(kind: 'distance' | 'time' | 'pace' | 'count', target: number, best: number | null): boolean {
  if (best === null) return false;
  return kind === 'time' || kind === 'pace' ? best <= target : best >= target;
}

/** How far along a goal is, 0 to 1. For times and paces, target over best, since lower is better. */
export function goalProgress(kind: 'distance' | 'time' | 'pace' | 'count', target: number, best: number | null): number {
  if (best === null || best <= 0 || target <= 0) return 0;
  const ratio = kind === 'time' || kind === 'pace' ? target / best : best / target;
  return Math.min(1, ratio);
}
