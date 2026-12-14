import { describe, expect, it, test } from '@jest/globals';
import { buildBlock, type PlannedSession, type RunRecord } from '../block';
import { stepsFor } from '../change';
import { addDays, mondayOf, weekdayLong } from '../dates';
import { DEFAULT_PREFERENCES, type Preferences } from '../preferences';
import { SEASON, type BlockKey } from '../season';
import { totalMinutes } from '../shape';

const mins = (s: PlannedSession) => (s.steps ? totalMinutes(s.steps) : 0);
const isHardType = (s: PlannedSession) => ['tempo', 'intervals', 'test'].includes(s.sessionType);
const prefs = (p: Partial<Preferences>): Preferences => ({ ...DEFAULT_PREFERENCES, ...p });

/** Builds each block up to `key` in turn, every run done, and returns that block. */
function build(key: BlockKey, p?: Preferences): PlannedSession[] {
  const runs: RunRecord[] = [];
  for (const block of SEASON) {
    if (block.key === 'april') continue;
    const sessions = buildBlock(block, runs, p);
    if (block.key === key) return sessions;
    runs.push(...sessions.filter((s) => s.code === 'RUN').map((s) => ({ date: s.date, minutes: mins(s) })));
  }
  throw new Error(key);
}

/** The block's whole weeks, Monday first. */
function weeks(sessions: PlannedSession[]): PlannedSession[][] {
  const mondays = [...new Set(sessions.map((s) => mondayOf(s.date)))].filter((m) => m >= '2027-01-01');
  return mondays.map((m) => sessions.filter((s) => mondayOf(s.date) === m));
}

describe('stepsFor', () => {
  it('fits short fast efforts into the time exactly', () => {
    const s = stepsFor('run', 'intervals', 30);
    expect(s.mainLabel).toBe('6 × 1 min hard');
    expect(totalMinutes(s)).toBe(30);
  });
  test.each([
    ['run', 'intervals', 20], ['swim', 'intervals', 30], ['swim', 'intervals', 45], ['bike', 'tempo', 30], ['bike', 'tempo', 50],
    ['run', 'easy', 25], ['run', 'long', 33], ['swim', 'technique', 30], ['strength', 'strength', 30],
  ] as const)('%s %s lasts %s minutes', (sport, type, minutes) => {
    const s = stepsFor(sport, type, minutes);
    expect(totalMinutes(s)).toBe(minutes);
    expect(s.blocks.every((b) => b.durationMin > 0)).toBe(true);
  });
});

describe('January', () => {
  const jan = build('january');
  it('has one thing on every day', () => {
    expect(jan.map((s) => s.date)).toEqual(Array.from({ length: 31 }, (_, i) => addDays('2027-01-01', i)));
  });
  test.each([
    ['2027-01-01', 'REST', 'rest', 0, false],
    ['2027-01-02', 'BKE', 'easy', 45, false],
    ['2027-01-03', 'RUN', 'easy', 30, false],
    ['2027-01-05', 'RUN', 'easy', 25, false],
    ['2027-01-06', 'SWM', 'easy', 35, true],
    ['2027-01-12', 'RUN', 'intervals', 30, false],
    ['2027-01-18', 'STR', 'strength', 45, false],
    ['2027-01-20', 'SWM', 'technique', 40, true],
    ['2027-01-23', 'BKE', 'long', 65, true],
    ['2027-01-24', 'RUN', 'long', 36, true],
  ])('%s is %s %s for %s minutes', (date, code, type, minutes, key) => {
    const s = jan.find((x) => x.date === date)!;
    expect([s.code, s.sessionType, mins(s), s.isAnchor]).toEqual([code, type, minutes, key]);
  });
  it('starts swimming with a relaxed check', () => {
    expect(jan.find((s) => s.date === '2027-01-06')!.title).toBe('Relaxed swim check');
  });
});

test.each([
  ['january', [30, 33, 36, 30]], ['february', [40, 44, 45, 32]], ['march', [50, 55, 58, 41]],
  ['may', [33, 36, 40, 30]], ['june', [44, 48, 53, 37]], ['july', [58, 64, 68, 48]],
] as [BlockKey, number[]][])('long runs in %s', (key, want) => {
  expect(build(key).filter((s) => s.code === 'RUN' && s.sessionType === 'long').map(mins)).toEqual(want);
});

describe.each(['january', 'february', 'march', 'may', 'june', 'july'] as BlockKey[])('%s', (key) => {
  const all = build(key);
  test.each(weeks(all).map((w) => [mondayOf(w[0].date), w] as const))('week of %s keeps the rules', (monday, week) => {
    expect(new Set(week.map((s) => s.date)).size).toBe(7);
    expect(week.filter((s) => s.sessionType === 'rest').map((s) => weekdayLong(s.date))).toEqual(
      key === 'july' ? ['Thursday', 'Friday'] : ['Friday'],
    );
    for (const s of week) if (!['Saturday', 'Sunday'].includes(weekdayLong(s.date))) expect(mins(s)).toBeLessThanOrEqual(50);
    expect(week.filter(isHardType)).toHaveLength(monday === '2027-01-04' ? 0 : 1);
    expect(week.filter(isHardType).every((s) => !s.isAnchor)).toBe(true);
  });
  it('puts the ride before the short run', () => {
    const saturday = all.filter((s) => weekdayLong(s.date) === 'Saturday' && s.date >= '2027-02-01');
    for (let i = 0; i < saturday.length; i += 2) expect([saturday[i].code, saturday[i + 1].code]).toEqual(['BKE', 'RUN']);
  });
});

it('has every day of March, across the clock change', () => {
  expect(new Set(build('march').map((s) => s.date)).size).toBe(28);
});
it('practises race effort in July’s long rides, which still count as long', () => {
  const ride = build('july').find((s) => s.date === '2027-07-10')!;
  expect([ride.sessionType, mins(ride), ride.steps!.mainLabel]).toEqual(['long', 120, '3 × 15 min race effort']);
});
it('restarts from 30 minutes when there are no recent runs', () => {
  const may = buildBlock(SEASON[4], []);
  expect(mins(may.find((s) => s.date === '2027-05-02')!)).toBe(33);
});
it('refuses April and the race block for now', () => {
  expect(() => buildBlock(SEASON[3], [])).toThrow('April is planned closer to the time');
  expect(() => buildBlock(SEASON[7], [])).toThrow('The race block is built with the taper');
});

describe('following the preferences', () => {
  it('moves a session’s day in every week, and rests on the day it left', () => {
    const jan = build('january', prefs({ days: { swim_1: 'Friday' } }));
    expect(jan.filter((s) => s.code === 'SWM').map((s) => weekdayLong(s.date))).toEqual(['Friday', 'Friday', 'Friday', 'Friday']);
    expect(jan.filter((s) => s.sessionType === 'rest' && s.date > '2027-01-03').map((s) => weekdayLong(s.date))).toEqual(Array(4).fill('Wednesday'));
  });
  it('plans no hard session when asked not to', () => {
    for (const key of ['january', 'march', 'june'] as BlockKey[]) expect(build(key, prefs({ hardSession: false })).filter(isHardType)).toEqual([]);
  });
  it('changes a sport’s length', () => {
    const swims = build('january', prefs({ lengths: { swim: 80 } })).filter((s) => s.code === 'SWM');
    expect(swims.map(mins)).toEqual([30, 30, 30, 20]);
  });
  it('can’t lengthen a long run past the 10% rule', () => {
    const runs = build('january', prefs({ lengths: { run: 120 } })).filter((s) => s.sessionType === 'long' && s.code === 'RUN');
    expect(runs.map(mins)).toEqual([30, 33, 36, 30]);
  });
  it('keeps weekdays to the longest I allow', () => {
    const feb = build('february', prefs({ weekdayMaxMin: 35 }));
    expect(Math.max(...feb.filter((s) => !['Saturday', 'Sunday'].includes(weekdayLong(s.date))).map(mins))).toBe(35);
  });
  it('always leaves a rest day, whatever is moved', () => {
    const spread = prefs({ days: { strength_1: 'Friday', long_ride: 'Monday', long_run: 'Saturday', weekday_run: 'Sunday' } });
    for (const key of ['january', 'february', 'june', 'july'] as BlockKey[]) {
      for (const week of weeks(build(key, spread))) expect(week.some((s) => s.sessionType === 'rest')).toBe(true);
    }
  });
});
