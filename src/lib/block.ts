// Fills in one block of the season: every session, from the season table and my preferences.
// Plain code: the same inputs always give the same month, and nothing here reads the clock or
// saves anything.
import type { ActivityType, IsoDate, SessionSteps, SessionType, SportBucket } from '../data/types';
import { purposeFor, stepsFor, titleFor } from './change';
import { addDays, mondayOf } from './dates';
import { stepsLoad } from './load';
import { DEFAULT_PREFERENCES, WEEKDAYS, type Preferences, type Slot, type Weekday } from './preferences';
import type { Block, PeakMinutes } from './season';

export interface PlannedSession {
  date: IsoDate;
  code: 'SWM' | 'BKE' | 'RUN' | 'STR' | 'REST';
  sessionType: SessionType;
  title: string;
  purpose: string;
  steps: SessionSteps | null;
  load: number;
  isAnchor: boolean;
}

/** A run already done or planned, for the long-run rule. */
export interface RunRecord {
  date: IsoDate;
  minutes: number;
}

const CODE: Record<SportBucket, 'SWM' | 'BKE' | 'RUN' | 'STR'> = { swim: 'SWM', bike: 'BKE', run: 'RUN', strength: 'STR' };

function session(date: IsoDate, sport: SportBucket, type: SessionType, steps: SessionSteps, isAnchor: boolean): PlannedSession {
  const activity = { name: 'Gym strength day', sportBucket: sport, creditMinutes: null } as ActivityType;
  return {
    date,
    code: CODE[sport],
    sessionType: type,
    title: titleFor(activity, type),
    purpose: purposeFor(activity, type),
    steps,
    load: stepsLoad(steps),
    isAnchor,
  };
}

const rest = (date: IsoDate): PlannedSession => ({
  date, code: 'REST', sessionType: 'rest', title: 'Rest', purpose: 'Recover.', steps: null, load: 0, isAnchor: false,
});

/** Saturday's July ride: three quarter-hours at race effort inside a long ride. */
function raceEffortRide(minutes: number): SessionSteps {
  const work = { part: 'main' as const, durationMin: 15, effort: 6 };
  const easy = { part: 'main' as const, durationMin: 5, effort: 4 };
  const spare = Math.max(2, minutes - 55);
  return {
    mainLabel: '3 × 15 min race effort',
    blocks: [
      { part: 'warmup', durationMin: Math.ceil(spare / 2), effort: 4 },
      work, easy, work, easy, work,
      { part: 'cooldown', durationMin: Math.floor(spare / 2), effort: 4 },
    ],
  };
}

// ---------------------------------------------------------------- the week

/** Share of the biggest week, for weeks 1 to 4. */
const WEEK_SHARE = [0.9, 0.95, 1, 0.7];

/** The usual day for each session, and what differs by block. */
const USUAL_DAYS: Record<Slot, Weekday> = {
  strength_1: 'Monday',
  swim_1: 'Tuesday',
  weekday_run: 'Tuesday',
  strength_2: 'Wednesday',
  weekday_ride: 'Wednesday',
  swim_2: 'Thursday',
  long_ride: 'Saturday',
  long_run: 'Sunday',
};
const BLOCK_DAYS: Partial<Record<Block['key'], Partial<Record<Slot, Weekday>>>> = {
  january: { swim_1: 'Wednesday', strength_2: 'Thursday' },
  // The hour-long swim is in open water, so it's at the weekend.
  july: { swim_2: 'Sunday' },
};

const SLOT_SPORT: Record<Slot, SportBucket> = {
  strength_1: 'strength', strength_2: 'strength', swim_1: 'swim', swim_2: 'swim',
  weekday_run: 'run', weekday_ride: 'bike', long_ride: 'bike', long_run: 'run',
};

/** Minutes in the biggest week for the slots this block uses, in the order they're done in a day. */
function slotsOf(block: Block, peak: PeakMinutes): [Slot, number][] {
  return [
    ['strength_1', peak.strength],
    ...(peak.strengthCount === 2 ? [['strength_2', peak.strength] as [Slot, number]] : []),
    ['swim_1', peak.swims[0]],
    ...(block.key === 'january' ? [['weekday_run', peak.shortRun] as [Slot, number]] : []),
    ...(peak.weekdayRide ? [['weekday_ride', peak.weekdayRide] as [Slot, number]] : []),
    ['long_ride', peak.longRide],
    ['long_run', peak.longRun],
    ...(peak.swims[1] ? [['swim_2', peak.swims[1]] as [Slot, number]] : []),
  ];
}

/** What a slot's session is, and whether the week is built around it. */
function kindOf(block: Block, slot: Slot, week: number, hard: boolean): { type: SessionType; isAnchor: boolean } {
  const fromJune = block.key === 'june' || block.key === 'july';
  switch (slot) {
    case 'strength_1':
    case 'strength_2':
      return { type: 'strength', isAnchor: false };
    case 'weekday_run':
      // January's first full week is for settling in.
      return { type: hard && week > 1 ? 'intervals' : 'easy', isAnchor: false };
    case 'weekday_ride':
      return { type: hard ? 'tempo' : 'endurance', isAnchor: false };
    case 'swim_1':
      // January's only swim is key. From February to May the first is the hard one, so it can be
      // eased in a week with a class; from June both are key.
      if (block.key === 'january' || fromJune) return { type: 'technique', isAnchor: true };
      return { type: hard ? 'intervals' : 'technique', isAnchor: false };
    case 'swim_2':
      return { type: fromJune ? 'endurance' : 'technique', isAnchor: true };
    case 'long_ride':
    case 'long_run':
      return { type: 'long', isAnchor: true };
  }
}

// ---------------------------------------------------------------- lengths

/** Never shorter than this: it's the length the season starts from. */
const LONG_RUN_FLOOR = 30;

/**
 * At most 10% longer than the longest run of the 30 days before, climbing to the block's figure
 * in week 3, then lighter.
 */
function longRunMinutes(block: Block, week: number, target: number, date: IsoDate, runs: RunRecord[]): number {
  if (week === 4) return Math.max(LONG_RUN_FLOOR, Math.round((target * 7) / 10));
  if (block.key === 'january' && week === 1) return LONG_RUN_FLOOR;
  const since = addDays(date, -30);
  const longest = Math.max(LONG_RUN_FLOOR, ...runs.filter((r) => r.date >= since && r.date < date).map((r) => r.minutes));
  return Math.min(Math.max(LONG_RUN_FLOOR, target), Math.round(longest * 1.1));
}

const toFive = (minutes: number) => Math.max(20, Math.round(minutes / 5) * 5);

// ---------------------------------------------------------------- the block

/** 1 to 3 January: a gentle start before the first full week. */
function newYear(): PlannedSession[] {
  return [
    rest('2027-01-01'),
    session('2027-01-02', 'bike', 'easy', stepsFor('bike', 'easy', 45), false),
    session('2027-01-03', 'run', 'easy', stepsFor('run', 'easy', 30), false),
  ];
}

/** Every session of a block in date order, rest days included, following my preferences. */
export function buildBlock(block: Block, pastRuns: RunRecord[], prefs: Preferences = DEFAULT_PREFERENCES): PlannedSession[] {
  if (!block.peak) throw new Error('April is planned closer to the time');
  if (block.key === 'race') throw new Error('The race block is built with the taper');
  const peak = block.peak;
  const out: PlannedSession[] = block.key === 'january' ? newYear() : [];
  const runs = [...pastRuns, ...out.filter((s) => s.code === 'RUN').map((s) => ({ date: s.date, minutes: 30 }))];
  const firstMonday = mondayOf(addDays(block.start, 6));

  for (let week = 1; week <= WEEK_SHARE.length; week++) {
    const monday = addDays(firstMonday, (week - 1) * 7);
    const planned: PlannedSession[] = [];
    for (const [slot, minutes] of slotsOf(block, peak)) {
      const sport = SLOT_SPORT[slot];
      const { type, isAnchor } = kindOf(block, slot, week, prefs.hardSession);
      const day = WEEKDAYS.indexOf(prefs.days[slot] ?? BLOCK_DAYS[block.key]?.[slot] ?? USUAL_DAYS[slot]);
      const date = addDays(monday, day);
      const share = (prefs.lengths[sport] ?? 100) / 100;
      const wanted = slot === 'long_run'
        ? longRunMinutes(block, week, Math.round(minutes * share), date, runs)
        : toFive(minutes * share * WEEK_SHARE[week - 1]);
      const length = day < 5 ? Math.min(wanted, prefs.weekdayMaxMin) : wanted;

      if (block.key === 'january' && slot === 'swim_1' && week === 1) {
        planned.push({
          ...session(date, 'swim', 'easy', stepsFor('swim', 'easy', length), isAnchor),
          title: 'Relaxed swim check',
          purpose: 'See how far you can go without stopping. Rest whenever you need to.',
        });
        continue;
      }
      const steps = slot === 'long_ride' && block.key === 'july' ? raceEffortRide(length) : stepsFor(sport, type, length);
      planned.push(session(date, sport, type, steps, isAnchor));
      if (slot === 'long_run') runs.push({ date, minutes: length });
      if (slot === 'long_ride' && block.key !== 'january') {
        // Straight after the ride, so it doesn't need a day of its own.
        planned.push(session(date, 'run', 'easy', stepsFor('run', 'easy', toFive(peak.shortRun * ((prefs.lengths.run ?? 100) / 100) * WEEK_SHARE[week - 1])), false));
      }
    }
    for (let d = 0; d < 7; d++) {
      const date = addDays(monday, d);
      const onDay = planned.filter((s) => s.date === date);
      out.push(...(onDay.length ? onDay : [rest(date)]));
    }
  }
  return out;
}
