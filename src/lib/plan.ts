// Plain logic behind the Today and Plan screens: what each row, cell and bar shows.
import type { ActivityType, IsoDate, MonthlyGoal, Phase, Prediction, Race, Session, SessionSteps } from '../data/types';
import { addDays, daysBetween, lastOfMonth, mondayOf, weekdayShort } from './dates';
import { classMinutes } from './load';
import { blockOfWeek, blockOn, goalMonth, type Block } from './season';
import { totalMinutes } from './shape';

/** Minutes a session lasts: from its steps, or a class's credited minutes. */
export function sessionMinutes(session: Session, activity: ActivityType | undefined): number {
  if (session.steps) return totalMinutes(session.steps);
  if (session.sessionType === 'class' && activity) return classMinutes(activity);
  return 0;
}

export function phaseOn(date: IsoDate, phases: Phase[]): Phase | undefined {
  return phases.find((p) => p.start <= date && date <= p.end);
}

/** Week number within a phase, counting the week the phase starts in as week 1. */
export function weekOfPhase(phase: Phase, date: IsoDate): number {
  return Math.floor(daysBetween(mondayOf(phase.start), mondayOf(date)) / 7) + 1;
}

/** The goal set for the month of the season `date` is in. */
export function goalFor(date: IsoDate, goals: MonthlyGoal[]): MonthlyGoal | undefined {
  const month = goalMonth(date);
  return goals.find((g) => g.month === month);
}

export function goalsFor(date: IsoDate, goals: MonthlyGoal[]): MonthlyGoal[] {
  const month = goalMonth(date);
  return goals.filter((g) => g.month === month);
}

/**
 * Change in predicted time over the last week: newest prediction against the newest one
 * at least 7 days older. Null when there isn't one that old yet.
 */
export function weeklyPredictionChange(newestFirst: Prediction[]): number | null {
  const [latest, ...older] = newestFirst;
  if (!latest) return null;
  const cutoff = new Date(latest.timestamp).getTime() - 7 * 86_400_000;
  const weekAgo = older.find((p) => new Date(p.timestamp).getTime() <= cutoff);
  return weekAgo ? latest.totalMin - weekAgo.totalMin : null;
}

export type DayStatus = 'done' | 'today' | 'planned' | 'suggested' | 'skipped' | 'rest';

export interface PlanDay {
  date: IsoDate;
  weekday: string;
  dayOfMonth: number;
  /** The session shown for the day: its first non-rest session, else its rest day. */
  session: Session | undefined;
  code: string;
  title: string;
  minutes: number;
  isKey: boolean;
  status: DayStatus;
  /** Other sessions that day. */
  more: number;
}

const STATUS_LABEL: Record<DayStatus, string> = {
  done: 'Done',
  today: 'Today',
  planned: 'Planned',
  suggested: 'Suggested',
  skipped: 'Skipped',
  rest: '',
};

export function statusLabel(status: DayStatus): string {
  return STATUS_LABEL[status];
}

function dayStatus(session: Session | undefined, date: IsoDate, today: IsoDate): DayStatus {
  if (!session || session.sessionType === 'rest') return 'rest';
  if (session.status === 'done') return 'done';
  if (session.status === 'skipped') return 'skipped';
  if (date === today) return 'today';
  return session.status;
}

/** A day's sessions in the order to show them, rest left out: the key one first, skipped ones last. */
export function trainingOn(date: IsoDate, sessions: Session[]): Session[] {
  return sessions
    .filter((s) => s.date === date && s.sessionType !== 'rest')
    .sort((a, b) => Number(a.status === 'skipped') - Number(b.status === 'skipped') || Number(b.isAnchor) - Number(a.isAnchor));
}

/** One day of the plan, by its first session. It's done only when everything not skipped is. */
export function planDay(
  date: IsoDate,
  sessions: Session[],
  activityTypes: Record<string, ActivityType>,
  today: IsoDate,
): PlanDay {
  const training = trainingOn(date, sessions);
  const session = training[0] ?? sessions.find((s) => s.date === date);
  const activity = session ? activityTypes[session.activityTypeId] : undefined;
  const first = dayStatus(session, date, today);
  const unfinished = training.some((s) => s.status !== 'done' && s.status !== 'skipped');
  const status = first === 'done' && unfinished ? (date === today ? 'today' : 'planned') : first;
  return {
    date,
    weekday: weekdayShort(date),
    dayOfMonth: Number(date.slice(8, 10)),
    session,
    code: status === 'rest' ? 'REST' : (activity?.code ?? ''),
    title: status === 'rest' ? 'Rest day' : (session?.title ?? ''),
    minutes: session && status !== 'rest' ? sessionMinutes(session, activity) : 0,
    isKey: !!session?.isAnchor,
    status,
    more: Math.max(0, training.length - 1),
  };
}

/** Monday to Sunday of the week starting `monday`. */
export function planWeek(
  monday: IsoDate,
  sessions: Session[],
  activityTypes: Record<string, ActivityType>,
  today: IsoDate,
): PlanDay[] {
  return Array.from({ length: 7 }, (_, i) => planDay(addDays(monday, i), sessions, activityTypes, today));
}

/** The month of the season a week belongs to, if its sessions haven't been filled in yet and the week isn't over. */
export function unfilledBlock(monday: IsoDate, original: Session[], today: IsoDate): Block | undefined {
  const sunday = addDays(monday, 6);
  if (sunday < today || original.some((s) => s.date >= monday && s.date <= sunday)) return undefined;
  return blockOfWeek(monday);
}

/** The same for the month view: the block most of the calendar month is in. */
export function unfilledMonth(firstOfMonth: IsoDate, original: Session[], today: IsoDate): Block | undefined {
  const block = blockOn(addDays(firstOfMonth, 14));
  if (!block || block.end < today || original.some((s) => s.date >= block.start && s.date <= block.end)) return undefined;
  return block;
}

/** The calendar for a month: whole weeks, Monday first, from the week of the 1st to the week of the last day. */
export function monthGrid(firstOfMonth: IsoDate): { dates: IsoDate[]; from: IsoDate; to: IsoDate } {
  const from = mondayOf(firstOfMonth);
  const to = addDays(mondayOf(lastOfMonth(firstOfMonth)), 6);
  const dates = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));
  return { dates, from, to };
}

export interface SeasonSegment {
  name: string;
  /** Short label that fits the segment: the first word, or its first letter for a short phase. */
  short: string;
  days: number;
  current: boolean;
}

/** Phases as a bar, each as wide as it is long, the one containing `today` marked. */
export function seasonBar(phases: Phase[], today: IsoDate): SeasonSegment[] {
  return [...phases]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((p) => {
      const days = daysBetween(p.start, p.end) + 1;
      const word = p.name.split(/[\s-]/)[0];
      return { name: p.name, short: days < 21 ? word[0] : word, days, current: p.start <= today && today <= p.end };
    });
}

export function daysToRace(race: Race, today: IsoDate): number {
  return daysBetween(today, race.date);
}

export interface StepRow {
  label: string;
  minutes: number;
  detail: string;
}

/**
 * The session's steps as three rows: warm-up, main set, cool-down. A main set of repeats
 * reads "3 × 8 min at effort 8, 2 min easy between"; otherwise its label and effort.
 */
export function stepRows(steps: SessionSteps): StepRow[] {
  const sum = (part: string) => steps.blocks.filter((b) => b.part === part);
  const rows: StepRow[] = [];
  const warm = sum('warmup');
  const main = sum('main');
  const cool = sum('cooldown');
  const effortText = (blocks: typeof warm) => {
    const efforts = blocks.map((b) => b.effort);
    const lo = Math.min(...efforts);
    const hi = Math.max(...efforts);
    return lo === hi ? `Effort ${lo} of 10` : `Effort ${lo} to ${hi} of 10`;
  };
  const minutes = (blocks: typeof warm) => blocks.reduce((s, b) => s + b.durationMin, 0);

  if (warm.length) rows.push({ label: 'Warm-up', minutes: minutes(warm), detail: effortText(warm) });
  if (main.length) rows.push({ label: 'Main set', minutes: minutes(main), detail: mainDetail(main) ?? `${steps.mainLabel}, ${effortText(main).toLowerCase()}` });
  if (cool.length) rows.push({ label: 'Cool-down', minutes: minutes(cool), detail: effortText(cool) });
  return rows;
}

function mainDetail(main: SessionSteps['blocks']): string | null {
  const top = Math.max(...main.map((b) => b.effort));
  const workAt = main.flatMap((b, i) => (b.effort === top ? [i] : []));
  if (workAt.length < 2) return null;
  const work = workAt.map((i) => main[i]);
  if (!work.every((b) => b.durationMin === work[0].durationMin)) return null;
  const between = main.slice(workAt[0], workAt[workAt.length - 1] + 1).filter((b) => b.effort !== top);
  const repeat = `${work.length} × ${work[0].durationMin} min at effort ${top}`;
  if (between.length > 0 && between.every((b) => b.durationMin === between[0].durationMin)) {
    return `${repeat}, ${between[0].durationMin} min easy between`;
  }
  return repeat;
}

/** The hardest effort in the session, for the header: "Up to effort 8 of 10". */
export function peakEffort(steps: SessionSteps): number {
  return Math.max(...steps.blocks.map((b) => b.effort));
}
