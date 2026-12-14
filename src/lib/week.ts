import type { ActivityType, IsoDate, Session } from '../data/types';
import { addDays, mondayOf, weekdayLetter } from './dates';
import { trainingOn } from './plan';

export interface WeekDay {
  date: IsoDate;
  letter: string;
  code: string;
  /** Every session's code that day, the first the same as `code`. */
  codes: string[];
  /** Sessions planned and done, skipped ones and rest left out. */
  planned: number;
  done: number;
  isToday: boolean;
  isDone: boolean;
  isRest: boolean;
}

/** Monday-to-Sunday strip for the week containing `today`. A day with no session counts as rest. */
export function buildWeek(
  today: IsoDate,
  sessions: Session[],
  activityTypes: Record<string, ActivityType>,
): WeekDay[] {
  const monday = mondayOf(today);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    const training = trainingOn(date, sessions).filter((s) => s.status !== 'skipped');
    const codes = training.map((s) => activityTypes[s.activityTypeId]?.code ?? '');
    const done = training.filter((s) => s.status === 'done').length;
    const isRest = training.length === 0;
    return {
      date,
      letter: weekdayLetter(date),
      code: codes[0] ?? 'REST',
      codes: isRest ? ['REST'] : codes,
      planned: training.length,
      done,
      isToday: date === today,
      isDone: !isRest && done === training.length,
      isRest,
    };
  });
}

/** "3/6": done sessions over planned sessions this week, rest days left out. */
export function weekCount(days: WeekDay[]): { done: number; planned: number } {
  return { done: days.reduce((n, d) => n + d.done, 0), planned: days.reduce((n, d) => n + d.planned, 0) };
}
