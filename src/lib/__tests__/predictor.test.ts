import { describe, expect, it } from '@jest/globals';
import { race } from '../../data/sample';
import type { Session, Workout } from '../../data/types';
import {
  DEFAULT_SETTINGS,
  changedEnough,
  formatLegTime,
  legEstimate,
  mostToGain,
  predict,
  riegel,
  testResults,
  type TestResult,
} from '../predictor';

const TODAY = '2026-12-02';

function w(id: string, date: string, sport: Workout['sport'], durationMin: number, distanceM: number | null, extra: Partial<Workout> = {}): Workout {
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
    matchedSessionId: null,
    manual: false,
    ...extra,
  };
}

describe('riegel', () => {
  it('scales a time to a longer distance, a little slower per km', () => {
    expect(riegel(25, 5000, 5000)).toBe(25);
    expect(riegel(25, 5000, 10000)).toBeCloseTo(52.1, 1);
  });
});

describe('legEstimate', () => {
  it('uses the newest test first', () => {
    const tests: TestResult[] = [
      { leg: 'swim', date: '2026-11-01', sessionId: 'a', timeMin: 9 },
      { leg: 'swim', date: '2026-11-28', sessionId: 'b', timeMin: 8.2 },
    ];
    const e = legEstimate('swim', race, [w('s', '2026-11-30', 'swim', 47, 1700)], tests, DEFAULT_SETTINGS, TODAY)!;
    expect(e.source).toBe('test');
    expect(e.minutes).toBeCloseTo(riegel(8.2, 400, 1500), 5);
    expect(e.latest).toBe('2026-11-28');
  });

  it('averages the best three recent efforts long enough to count', () => {
    const rides = [
      w('a', '2026-11-10', 'bike', 60, 25000),
      w('b', '2026-11-17', 'bike', 75, 30000),
      w('c', '2026-11-24', 'bike', 70, 30000),
      w('d', '2026-11-29', 'bike', 90, 30000), // slowest, left out
      w('e', '2026-11-30', 'bike', 30, 12000), // under 20 km
      w('f', '2026-09-01', 'bike', 50, 25000), // too long ago
    ];
    const e = legEstimate('bike', race, rides, [], DEFAULT_SETTINGS, TODAY)!;
    expect(e).toMatchObject({ source: 'workouts', count: 3, spread: 0.05, latest: '2026-11-24' });
    const expected = [riegel(60, 25000, 40000), riegel(75, 30000, 40000), riegel(70, 30000, 40000)];
    expect(e.minutes).toBeCloseTo(expected.reduce((a, b) => a + b) / 3, 5);
  });

  it('counts a 4.9 km run as a 5 km effort, and slows the run by the fatigue factor', () => {
    const e = legEstimate('run', race, [w('r', '2026-11-30', 'run', 25, 4900)], [], DEFAULT_SETTINGS, TODAY)!;
    expect(e.count).toBe(1);
    expect(e.minutes).toBeCloseTo(riegel(25, 4900, 10000) * 1.08, 5);
  });

  it('falls back to the manual estimate, then to nothing', () => {
    const settings = { ...DEFAULT_SETTINGS, manual: { swimPer100mS: 120, bikeKmh: 30, runPerKmS: 300 } };
    expect(legEstimate('swim', race, [], [], settings, TODAY)).toMatchObject({ source: 'manual', minutes: 30, spread: 0.15 });
    expect(legEstimate('bike', race, [], [], settings, TODAY)?.minutes).toBe(80);
    expect(legEstimate('run', race, [], [], settings, TODAY)?.minutes).toBeCloseTo(50 * 1.08, 5);
    expect(legEstimate('swim', race, [], [], DEFAULT_SETTINGS, TODAY)).toBeNull();
  });
});

describe('predict', () => {
  const manual = { ...DEFAULT_SETTINGS, manual: { swimPer100mS: 120, bikeKmh: 30, runPerKmS: 300 } };

  it('adds the legs and transitions, with a range from how sure each leg is', () => {
    const r = predict(race, [], [], manual, TODAY);
    expect(r.missing).toEqual([]);
    // 5:00 per km over 10 km is 50 min, 54 off the bike.
    expect(r.prediction!.legs).toEqual({ swimMin: 30, t1Min: 5, bikeMin: 80, t2Min: 3, runMin: 54 });
    expect(r.prediction!.totalMin).toBe(172);
    // Manual estimates: 15% either side of the three legs' 164 min.
    expect(r.prediction!.rangeMin).toEqual([147.4, 196.6]);
  });

  it('narrows the range with real data', () => {
    const data = [w('s', '2026-11-30', 'swim', 30, 1500), w('b', '2026-11-29', 'bike', 80, 40000), w('r', '2026-11-28', 'run', 50, 10000)];
    const [lo, hi] = predict(race, data, [], manual, TODAY).prediction!.rangeMin;
    const [mlo, mhi] = predict(race, [], [], manual, TODAY).prediction!.rangeMin;
    expect(hi - lo).toBeLessThan(mhi - mlo);
  });

  it('names the legs with nothing to go on', () => {
    const r = predict(race, [w('b', '2026-11-29', 'bike', 80, 40000)], [], DEFAULT_SETTINGS, TODAY);
    expect(r.prediction).toBeNull();
    expect(r.missing).toEqual(['swim', 'run']);
  });
});

describe('testResults', () => {
  const session = (id: string, date: string, leg: string, status: Session['status'] = 'done'): Session => ({
    id,
    date,
    activityTypeId: leg,
    sessionType: 'test',
    title: '',
    purpose: '',
    steps: null,
    load: 0,
    isAnchor: false,
    status,
    source: 'me',
  });
  it('takes the time from the matched workout, scaled to the test distance', () => {
    const results = testResults(
      [session('t1', '2026-11-21', 'swim'), session('t2', '2026-11-28', 'run'), session('t3', '2026-12-05', 'run', 'planned')],
      [
        w('a', '2026-11-21', 'swim', 8.5, 400, { matchedSessionId: 't1' }),
        w('b', '2026-11-28', 'run', 26, 5100, { matchedSessionId: 't2' }),
      ],
      (s) => s.activityTypeId as 'swim' | 'run',
    );
    expect(results.map((r) => [r.leg, r.date])).toEqual([
      ['swim', '2026-11-21'],
      ['run', '2026-11-28'],
    ]);
    expect(results[0].timeMin).toBe(8.5);
    expect(results[1].timeMin).toBeCloseTo(riegel(26, 5100, 5000), 5);
  });
});

describe('changedEnough and mostToGain', () => {
  const p = { timestamp: '', legs: { swimMin: 38, t1Min: 5, bikeMin: 85, t2Min: 3, runMin: 54 }, totalMin: 185, rangeMin: [170, 205] as [number, number] };
  it('saves only a change of half a minute or more', () => {
    expect(changedEnough(undefined, p)).toBe(true);
    expect(changedEnough(p, { ...p, legs: { ...p.legs, runMin: 54.4 } })).toBe(false);
    expect(changedEnough(p, { ...p, legs: { ...p.legs, runMin: 54.5 } })).toBe(true);
    expect(changedEnough(p, { ...p, rangeMin: [169, 205] })).toBe(true);
  });
  it('finds the leg furthest over its typical share: the canvas’s swim', () => {
    expect(mostToGain(p)).toBe('swim');
    expect(mostToGain({ legs: { ...p.legs, swimMin: 25, runMin: 70 } })).toBe('run');
  });
  it('formats leg times like the canvas', () => {
    expect(formatLegTime(38)).toBe('38′');
    expect(formatLegTime(85)).toBe('1:25');
  });
});
