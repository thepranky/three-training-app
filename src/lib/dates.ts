import type { IsoDate } from '../data/types';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Local calendar date as "YYYY-MM-DD". */
export function toIsoDate(d: Date): IsoDate {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parse "YYYY-MM-DD" as a local date at midnight. */
export function fromIsoDate(iso: IsoDate): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso: IsoDate, days: number): IsoDate {
  const d = fromIsoDate(iso);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}

/** Whole calendar days from `from` to `to` (negative if `to` is earlier). DST-safe. */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  const a = fromIsoDate(from);
  const b = fromIsoDate(to);
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

/** Monday of the week containing `iso`. */
export function mondayOf(iso: IsoDate): IsoDate {
  const d = fromIsoDate(iso);
  const offset = (d.getDay() + 6) % 7;
  return addDays(iso, -offset);
}

/** "Thu 3 Dec" */
export function formatDayShort(iso: IsoDate): string {
  const d = fromIsoDate(iso);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "December" */
export function monthName(iso: IsoDate): string {
  return MONTHS_LONG[fromIsoDate(iso).getMonth()];
}

/** Days left in the month after today, e.g. 3 Dec gives 28. */
export function daysLeftInMonth(iso: IsoDate): number {
  const d = fromIsoDate(iso);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return last - d.getDate();
}

/** Single-letter weekday for the week strip: M T W T F S S. */
export function weekdayLetter(iso: IsoDate): string {
  return WEEKDAYS[fromIsoDate(iso).getDay()][0];
}

/** "December 2026" */
export function formatMonthYear(iso: IsoDate): string {
  return `${monthName(iso)} ${fromIsoDate(iso).getFullYear()}`;
}

/** "30 Nov", the short day and month. */
export function formatDayMonth(iso: IsoDate): string {
  const d = fromIsoDate(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** Three-letter weekday, "Mon". */
export function weekdayShort(iso: IsoDate): string {
  return WEEKDAYS[fromIsoDate(iso).getDay()];
}

/** First day of the month `iso` falls in, moved by `months`. */
export function addMonths(iso: IsoDate, months: number): IsoDate {
  const d = fromIsoDate(iso);
  return toIsoDate(new Date(d.getFullYear(), d.getMonth() + months, 1));
}

/** Last day of the month `iso` falls in. */
export function lastOfMonth(iso: IsoDate): IsoDate {
  const d = fromIsoDate(iso);
  return toIsoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

/** Full weekday, "Thursday". */
export function weekdayLong(iso: IsoDate): string {
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][fromIsoDate(iso).getDay()];
}
