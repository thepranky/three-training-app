import { describe, expect, it } from '@jest/globals';
import { activityTypes, sampleSessions } from '../../data/sample';
import type { MonthlyGoal, Prediction, Session, Workout } from '../../data/types';
import {
  classesDone,
  donePercent,
  formatTimeChange,
  goalBest,
  hoursByPeriod,
  nextTest,
  periods,
  predictionChange,
  testSummaries,
  trendPoints,
} from '../progress';

const TODAY = '2026-12-02';

function w(id: string, date: string, sport: Workout['sport'], durationMin: number, distanceM: number | null, matched: string | null = null): Workout {
  return {
    id,
    healthkitId: id,
    startAt: `${date}T07:00:00Z`,
    date,
    sport,
    healthkitType: 'x',
    durationMin,
    distanceM,
    avgHr: null,
    maxHr: null,
    matchedSessionId: matched,
    manual: false,
  };
}

describe('periods', () => {
  it('labels eight weeks like the canvas, the month only where it changes', () => {
    expect(periods('week', TODAY).map((p) => p.label)).toEqual(['12 Oct', '19', '26', '2 Nov', '9', '16', '23', 'Now']);
    expect(periods('week', TODAY)[7]).toMatchObject({ from: '2026-11-30', to: '2026-12-06' });
  });
  it('labels six months', () => {
    expect(periods('month', TODAY).map((p) => p.label)).toEqual(['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Now']);
    expect(periods('month', TODAY)[0]).toMatchObject({ from: '2026-07-01', to: '2026-07-31' });
  });
});

describe('hours', () => {
  // 30 Nov week: SWM 47, BRY 50 (class), SPN 45 (class), RUN 48, REST, SWM 47, BKE 75. Done before 2 Dec.
  const week = sampleSessions('2026-11-30', '2026-12-06', TODAY);
  const list = periods('week', TODAY).slice(-1);

  it('plans the week as it stands and counts what is done, by real time', () => {
    const workouts = [w('a', '2026-11-30', 'swim', 40, 1500, 'sample-2026-11-30'), w('x', '2026-12-01', 'run', 20, 4000)];
    const [h] = hoursByPeriod(list, week, workouts, activityTypes);
    expect(h.planned).toBeCloseTo((47 + 50 + 45 + 48 + 47 + 75) / 60, 5);
    // Monday's swim by its workout (40), Tuesday's Barry's by its credit (50), plus the extra run (20).
    expect(h.done).toBeCloseTo((40 + 50 + 20) / 60, 5);
    expect(donePercent([h])).toBe(Math.round(((110 / 60) / (312 / 60)) * 100));
  });

  it('can leave out sessions not yet due', () => {
    const [h] = hoursByPeriod(list, week, [], activityTypes, '2026-12-01');
    expect(h.planned).toBeCloseTo((47 + 50) / 60, 5);
  });

  it('leaves suggested sessions out and has no percentage with nothing planned', () => {
    const suggested = week.map((s) => ({ ...s, status: 'suggested' as const }));
    expect(hoursByPeriod(list, suggested, [], activityTypes)[0].planned).toBe(0);
    expect(donePercent([{ label: '', planned: 0, done: 1 }])).toBeNull();
  });

  it('counts classes done', () => {
    expect(classesDone(week, activityTypes, '2026-11-30', TODAY)).toBe(1);
  });
});

describe('goalBest', () => {
  const goal = (kind: MonthlyGoal['kind'], sport: MonthlyGoal['sport'] = 'swim'): MonthlyGoal => ({
    id: 'g',
    month: '2026-12-01',
    kind,
    sport,
    description: '',
    target: 1,
    currentBest: null,
  });
  const workouts = [
    w('a', '2026-12-01', 'swim', 30, 1100),
    w('b', '2026-12-02', 'swim', 20, 800),
    w('c', '2026-11-30', 'swim', 60, 2000), // November
    w('d', '2026-12-02', 'run', 25, 5000),
  ];
  it('takes the longest single swim for a distance goal', () => {
    expect(goalBest(goal('distance'), workouts, [])).toBe(1100);
  });
  it('takes the fastest pace per 100 m swimming, per km running', () => {
    expect(goalBest(goal('pace'), workouts, [])).toBe(150);
    expect(goalBest(goal('pace', 'run'), workouts, [])).toBe(300);
  });
  it('counts over the season’s month, not the calendar’s', () => {
    const june = { ...goal('count'), month: '2027-06-01' };
    expect(goalBest(june, [w('a', '2027-05-24', 'swim', 30, 900), w('b', '2027-06-21', 'swim', 30, 900)], [])).toBe(1);
  });
  it('counts workouts, and times come from tests', () => {
    expect(goalBest(goal('count'), workouts, [])).toBe(2);
    expect(goalBest(goal('time'), workouts, [{ leg: 'swim', date: '2026-12-01', sessionId: 't', timeMin: 8.2 }])).toBeCloseTo(492, 5);
    expect(goalBest(goal('time'), workouts, [])).toBeNull();
  });
});

describe('tests', () => {
  it('compares each leg’s newest test with the one before', () => {
    const s = testSummaries([
      { leg: 'swim', date: '2026-10-10', sessionId: 'a', timeMin: 8 + 40 / 60 },
      { leg: 'run', date: '2026-10-20', sessionId: 'b', timeMin: 27.5 },
      { leg: 'swim', date: '2026-11-28', sessionId: 'c', timeMin: 8.2 },
    ]);
    expect(s.map((x) => [x.leg, x.changeS])).toEqual([
      ['swim', -28],
      ['run', null],
    ]);
  });
  it('finds the next planned test', () => {
    const sessions = [
      { id: 'a', date: '2026-12-12', sessionType: 'test', status: 'planned' },
      { id: 'b', date: '2026-12-05', sessionType: 'test', status: 'skipped' },
      { id: 'c', date: '2026-12-26', sessionType: 'test', status: 'planned' },
    ] as Session[];
    expect(nextTest(sessions, TODAY)?.id).toBe('a');
  });
  it('formats changes like the canvas', () => {
    expect(formatTimeChange(-28)).toBe('↓ 28 s');
    expect(formatTimeChange(-80)).toBe('↓ 1:20');
    expect(formatTimeChange(5)).toBe('↑ 5 s');
  });
});

describe('predictor trend', () => {
  const p = (day: string, total: number): Prediction => ({
    timestamp: `${day}T08:00:00.000Z`,
    legs: { swimMin: 0, t1Min: 0, bikeMin: 0, t2Min: 0, runMin: 0 },
    totalMin: total,
    rangeMin: [total - 10, total + 10],
  });
  const newestFirst = [p('2026-12-02', 185), p('2026-12-02', 186), p('2026-11-25', 189), p('2026-11-01', 200)];

  it('keeps the last estimate of each day, oldest first, spaced by time', () => {
    const t = trendPoints(newestFirst);
    expect(t.map((x) => x.total)).toEqual([200, 189, 185]);
    expect(t[0].x).toBe(0);
    expect(t[2].x).toBe(1);
  });
  it('gives the change over a week or a month', () => {
    expect(predictionChange(newestFirst, 'week')).toBe(-4);
    expect(predictionChange(newestFirst, 'month')).toBe(-15);
  });
});
