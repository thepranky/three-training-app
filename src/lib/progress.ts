// What the Progress screen shows, as plain code: hours planned against done, monthly goals
// filled in from workouts, test results, and the predictor's trend.
import type { ActivityType, IsoDate, MonthlyGoal, Prediction, Session, Workout } from '../data/types';
import { addDays, addMonths, fromIsoDate, lastOfMonth, mondayOf } from './dates';
import type { Leg, TestResult } from './predictor';
import { creditedMinutes } from './rules';
import { goalDates } from './season';

// ---------------------------------------------------------------- periods

export type ProgressView = 'week' | 'month';

export interface Period {
  from: IsoDate;
  to: IsoDate;
  label: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The last eight weeks or six months, oldest first, the current one labelled "Now".
 * Weeks read "12 Oct", "19", "26", "2 Nov": the month only where it changes.
 */
export function periods(view: ProgressView, today: IsoDate): Period[] {
  if (view === 'month') {
    const first = `${today.slice(0, 7)}-01`;
    return Array.from({ length: 6 }, (_, i) => {
      const from = addMonths(first, i - 5);
      return { from, to: lastOfMonth(from), label: i === 5 ? 'Now' : MONTHS[Number(from.slice(5, 7)) - 1] };
    });
  }
  const monday = mondayOf(today);
  return Array.from({ length: 8 }, (_, i) => {
    const from = addDays(monday, (i - 7) * 7);
    const prev = addDays(from, -7);
    const day = Number(from.slice(8, 10));
    const label =
      i === 7 ? 'Now' : i === 0 || prev.slice(5, 7) !== from.slice(5, 7) ? `${day} ${MONTHS[Number(from.slice(5, 7)) - 1]}` : String(day);
    return { from, to: addDays(from, 6), label };
  });
}

// ---------------------------------------------------------------- hours

export interface PeriodHours {
  label: string;
  planned: number;
  done: number;
}

const inRange = (date: IsoDate, p: { from: IsoDate; to: IsoDate }) => date >= p.from && date <= p.to;

/**
 * Hours planned and done per period. Planned is the plan as it stands (skipped sessions
 * included, since they were planned); done counts completed sessions by the workout's real
 * time, classes by their credit profile, plus extra workouts. With `until`, sessions after
 * that day are left out, so done can be compared with what was due so far.
 */
export function hoursByPeriod(
  list: Period[],
  sessions: Session[],
  workouts: Workout[],
  activityTypes: Record<string, ActivityType>,
  until?: IsoDate,
): PeriodHours[] {
  const byWorkout = new Map(workouts.filter((w) => w.matchedSessionId).map((w) => [w.matchedSessionId, w]));
  const sum = (credit: Partial<Record<string, number>>) => Object.values(credit).reduce<number>((a, m) => a + (m ?? 0), 0);
  return list.map((p) => {
    let planned = 0;
    let done = 0;
    for (const s of sessions.filter((x) => inRange(x.date, p) && x.status !== 'suggested' && (!until || x.date <= until))) {
      const activity = activityTypes[s.activityTypeId];
      planned += sum(creditedMinutes(s, activity));
      if (s.status === 'done') done += sum(creditedMinutes(s, activity, byWorkout.get(s.id)));
    }
    for (const w of workouts.filter((x) => !x.matchedSessionId && inRange(x.date, p))) done += w.durationMin;
    return { label: p.label, planned: planned / 60, done: done / 60 };
  });
}

/** Done as a share of planned, over all the periods; null when nothing was planned. */
export function donePercent(hours: PeriodHours[]): number | null {
  const planned = hours.reduce((a, h) => a + h.planned, 0);
  if (planned <= 0) return null;
  return Math.round((hours.reduce((a, h) => a + h.done, 0) / planned) * 100);
}

/** Classes done between two dates. */
export function classesDone(sessions: Session[], activityTypes: Record<string, ActivityType>, from: IsoDate, to: IsoDate): number {
  return sessions.filter((s) => s.status === 'done' && inRange(s.date, { from, to }) && !!activityTypes[s.activityTypeId]?.creditMinutes)
    .length;
}

// ---------------------------------------------------------------- goals

/**
 * A goal's current best from its month's workouts (and tests, for times):
 * distance, the longest single workout; time, the fastest test; pace, the fastest pace
 * (per 100 m swimming, per km otherwise); count, the number of workouts.
 */
export function goalBest(goal: MonthlyGoal, workouts: Workout[], tests: TestResult[]): number | null {
  const month = goalDates(goal.month);
  const mine = workouts.filter((w) => w.sport === goal.sport && inRange(w.date, month));
  switch (goal.kind) {
    case 'distance': {
      const longest = Math.max(0, ...mine.map((w) => w.distanceM ?? 0));
      return longest > 0 ? longest : null;
    }
    case 'time': {
      const times = tests.filter((t) => t.leg === goal.sport && inRange(t.date, month)).map((t) => t.timeMin * 60);
      return times.length ? Math.min(...times) : null;
    }
    case 'pace': {
      const per = goal.sport === 'swim' ? 100 : 1000;
      const paces = mine
        .filter((w) => (w.distanceM ?? 0) >= per && w.durationMin > 0)
        .map((w) => (w.durationMin * 60 * per) / (w.distanceM as number));
      return paces.length ? Math.min(...paces) : null;
    }
    case 'count':
      return mine.length || null;
  }
}

// ---------------------------------------------------------------- tests

export interface TestSummary {
  leg: Leg;
  latest: TestResult;
  previous: TestResult | null;
  /** Seconds faster (negative) or slower than the previous test. */
  changeS: number | null;
}

/** The newest result per leg, against the one before it. */
export function testSummaries(results: TestResult[]): TestSummary[] {
  const out: TestSummary[] = [];
  for (const leg of ['swim', 'run', 'bike'] as Leg[]) {
    const mine = results.filter((r) => r.leg === leg);
    const latest = mine.at(-1);
    if (!latest) continue;
    const previous = mine.at(-2) ?? null;
    out.push({ leg, latest, previous, changeS: previous ? Math.round((latest.timeMin - previous.timeMin) * 60) : null });
  }
  return out;
}

/** The next planned test from today on. */
export function nextTest(sessions: Session[], today: IsoDate): Session | undefined {
  return sessions
    .filter((s) => s.sessionType === 'test' && s.date >= today && s.status !== 'skipped' && s.status !== 'done')
    .sort((a, b) => a.date.localeCompare(b.date))[0];
}

/** "↓ 28 s", "↓ 1:20", "↑ 5 s". */
export function formatTimeChange(seconds: number): string {
  const s = Math.abs(Math.round(seconds));
  if (s === 0) return 'Same';
  const body = s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return `${seconds < 0 ? '↓' : '↑'} ${body}`;
}

/** "October" from "2026-10-14". */
export function monthOf(date: IsoDate): string {
  return fromIsoDate(date).toLocaleDateString('en-GB', { month: 'long' });
}

// ---------------------------------------------------------------- predictor trend

/** Change in predicted time over the view: since a week ago, or since a month ago. */
export function predictionChange(newestFirst: Prediction[], view: ProgressView): number | null {
  const [latest, ...older] = newestFirst;
  if (!latest) return null;
  const days = view === 'week' ? 7 : 30;
  const cutoff = new Date(latest.timestamp).getTime() - days * 86_400_000;
  const then = older.find((p) => new Date(p.timestamp).getTime() <= cutoff);
  return then ? latest.totalMin - then.totalMin : null;
}

export interface TrendPoint {
  x: number;
  total: number;
  low: number;
  high: number;
}

/**
 * The predictions as a chart: one point per day (the day's last estimate), oldest first,
 * x from 0 to 1 by time.
 */
export function trendPoints(newestFirst: Prediction[]): TrendPoint[] {
  const perDay = new Map<string, Prediction>();
  for (const p of [...newestFirst].reverse()) perDay.set(p.timestamp.slice(0, 10), p);
  const list = [...perDay.values()];
  if (!list.length) return [];
  const t0 = new Date(list[0].timestamp).getTime();
  const span = new Date(list[list.length - 1].timestamp).getTime() - t0;
  return list.map((p) => ({
    x: span > 0 ? (new Date(p.timestamp).getTime() - t0) / span : 1,
    total: p.totalMin,
    low: p.rangeMin[0],
    high: p.rangeMin[1],
  }));
}
