// The season from 1 January to race day, as plain data. Each block is a "month" of whole weeks,
// filled in one at a time by src/lib/block.ts. Nothing here reads the clock.
import type { IsoDate, SportBucket } from '../data/types';
import { addDays, daysBetween, lastOfMonth, mondayOf } from './dates';

export type BlockKey = 'january' | 'february' | 'march' | 'april' | 'may' | 'june' | 'july' | 'race';

/** Minutes of each session in the block's biggest week. */
export interface PeakMinutes {
  /** One or two swims, the second the longer when they differ. */
  swims: number[];
  longRide: number;
  weekdayRide: number | null;
  /** On a weekday in January; straight after the long ride from February. */
  shortRun: number;
  longRun: number;
  strength: number;
  strengthCount: 1 | 2;
}

export interface BlockGoal {
  kind: 'distance' | 'count';
  sport: SportBucket;
  description: string;
  target: number;
}

export interface Block {
  key: BlockKey;
  name: string;
  start: IsoDate;
  end: IsoDate;
  /** The phase it starts in. */
  phase: string;
  /** First of the month it's named after, where its goal is stored. */
  month: IsoDate;
  focus: string;
  /** Null for April, which is mostly a break. */
  peak: PeakMinutes | null;
  goal: BlockGoal | null;
}

export const SEASON_START: IsoDate = '2027-01-01';

export const SEASON: Block[] = [
  {
    key: 'january', name: 'January', start: SEASON_START, end: '2027-01-31', phase: 'Base', month: '2027-01-01',
    focus: 'Routine, find my swim level',
    peak: { swims: [40], longRide: 65, weekdayRide: null, shortRun: 30, longRun: 36, strength: 45, strengthCount: 2 },
    goal: { kind: 'count', sport: 'swim', description: 'Swim 4 times', target: 4 },
  },
  {
    key: 'february', name: 'February', start: '2027-02-01', end: '2027-02-28', phase: 'Base', month: '2027-02-01',
    focus: 'Second swim, short run straight after the ride',
    peak: { swims: [40, 40], longRide: 75, weekdayRide: null, shortRun: 20, longRun: 45, strength: 45, strengthCount: 2 },
    goal: { kind: 'distance', sport: 'swim', description: 'Swim 400 m without stopping', target: 400 },
  },
  {
    key: 'march', name: 'March', start: '2027-03-01', end: '2027-03-28', phase: 'Base', month: '2027-03-01',
    focus: 'Longer weekend sessions',
    peak: { swims: [45, 45], longRide: 90, weekdayRide: null, shortRun: 20, longRun: 58, strength: 45, strengthCount: 2 },
    goal: { kind: 'distance', sport: 'swim', description: 'Swim 750 m without stopping', target: 750 },
  },
  {
    key: 'april', name: 'April', start: '2027-03-29', end: '2027-04-25', phase: 'Break', month: '2027-04-01',
    focus: 'A break, then one gentle week',
    peak: null,
    goal: { kind: 'count', sport: 'run', description: 'Run 6 times', target: 6 },
  },
  {
    key: 'may', name: 'May', start: '2027-04-26', end: '2027-05-23', phase: 'Build', month: '2027-05-01',
    focus: 'Road bike, first open water',
    peak: { swims: [45, 45], longRide: 90, weekdayRide: null, shortRun: 20, longRun: 40, strength: 45, strengthCount: 2 },
    goal: { kind: 'distance', sport: 'bike', description: 'Ride 30 km in one go', target: 30_000 },
  },
  {
    key: 'june', name: 'June', start: '2027-05-24', end: '2027-06-20', phase: 'Build', month: '2027-06-01',
    focus: 'Weekday ride, harder efforts',
    peak: { swims: [45, 45], longRide: 105, weekdayRide: 45, shortRun: 20, longRun: 53, strength: 45, strengthCount: 1 },
    goal: { kind: 'distance', sport: 'swim', description: 'Swim 1,500 m without stopping', target: 1500 },
  },
  {
    key: 'july', name: 'July', start: '2027-06-21', end: '2027-07-18', phase: 'Peak', month: '2027-07-01',
    focus: 'Biggest weeks, full-race practice',
    peak: { swims: [45, 60], longRide: 120, weekdayRide: 50, shortRun: 30, longRun: 68, strength: 45, strengthCount: 1 },
    goal: { kind: 'distance', sport: 'bike', description: 'Ride 40 km in one go', target: 40_000 },
  },
  {
    key: 'race', name: 'Race', start: '2027-07-19', end: '2027-08-22', phase: 'Peak', month: '2027-08-01',
    focus: 'Two big weeks, one medium, two-week taper',
    peak: { swims: [45, 60], longRide: 120, weekdayRide: 50, shortRun: 30, longRun: 70, strength: 45, strengthCount: 1 },
    goal: null,
  },
];

export function blockOn(date: IsoDate): Block | undefined {
  return SEASON.find((b) => b.start <= date && date <= b.end);
}

/** The block a week belongs to: the one its Sunday is in, since January starts on a Friday. */
export function blockOfWeek(monday: IsoDate): Block | undefined {
  return blockOn(addDays(monday, 6));
}

/** 1 for the block's first whole week. January's first three days are week 0. */
export function weekOfBlock(block: Block, monday: IsoDate): number {
  const first = mondayOf(block.start) === block.start ? block.start : addDays(mondayOf(block.start), 7);
  return Math.round(daysBetween(first, monday) / 7) + 1;
}

const TWO_HARD: BlockKey[] = ['march', 'june', 'july', 'race'];
const TAPER_START: IsoDate = '2027-08-09';

/** The most hard sessions that week, classes included; null outside the season. */
export function hardCapFor(monday: IsoDate): number | null {
  const block = blockOfWeek(monday);
  if (!block) return null;
  return TWO_HARD.includes(block.key) && monday < TAPER_START ? 2 : 1;
}

/** First of the month whose goal counts on `date`: the block's month, or the calendar month. */
export function goalMonth(date: IsoDate): IsoDate {
  return blockOn(date)?.month ?? `${date.slice(0, 7)}-01`;
}

/** The days a goal stored under `month` counts over. */
export function goalDates(month: IsoDate): { from: IsoDate; to: IsoDate } {
  const block = SEASON.find((b) => b.month === month);
  return block ? { from: block.start, to: block.end } : { from: month, to: lastOfMonth(month) };
}

/** "5 h 10", to the nearest ten minutes. */
export function peakHoursText({ peak }: Block): string {
  if (!peak) return 'Under 1 h';
  const total =
    peak.swims.reduce((sum, m) => sum + m, 0) +
    peak.longRide + (peak.weekdayRide ?? 0) + peak.shortRun + peak.longRun + peak.strength * peak.strengthCount;
  const rounded = Math.round(total / 10) * 10;
  return [`${Math.floor(rounded / 60)} h`, ...(rounded % 60 ? [rounded % 60] : [])].join(' ');
}
