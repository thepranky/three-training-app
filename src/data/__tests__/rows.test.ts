import { describe, expect, it } from '@jest/globals';
import { toMonthlyGoal, toPhase, toPrediction, toSession, toWorkout } from '../rows';
import { DEFAULT_SETTINGS, legOf, predict, testResults } from '../../lib/predictor';
import { sampleSource } from '../source';

describe('database rows to app types', () => {
  it('maps a session, reading numerics sent as strings', () => {
    const s = toSession({
      id: 'a',
      date: '2026-12-03',
      activity_type_id: 'run',
      session_type: 'tempo',
      title: 'Tempo run',
      purpose: 'p',
      steps: null,
      load: '26.4' as unknown as number,
      is_anchor: false,
      status: 'planned',
      source: 'generated',
    });
    expect(s).toMatchObject({ id: 'a', activityTypeId: 'run', sessionType: 'tempo', load: 26.4, isAnchor: false });
  });

  it('keeps empty phase targets empty', () => {
    const p = toPhase({
      id: 'p',
      name: 'Base',
      start_date: '2027-01-01',
      end_date: '2027-03-31',
      load_swim: null,
      load_bike: '120' as unknown as number,
      load_run: null,
      load_strength: null,
      hard_session_cap: null,
      rest_days: 1,
    });
    expect(p.weeklyTargets).toEqual({ loadPerBucket: { swim: null, bike: 120, run: null, strength: null }, hardSessionCap: null, restDays: 1 });
  });

  it('maps a goal with no best yet, and a prediction', () => {
    expect(toMonthlyGoal({ id: 'g', month: '2026-12-01', kind: 'distance', sport: 'swim', description: 'd', target: 1500, current_best: null }).currentBest).toBeNull();
    const p = toPrediction({
      created_at: '2026-12-01T08:00:00Z',
      swim_min: 35,
      t1_min: 4,
      bike_min: 82,
      t2_min: 2,
      run_min: 62,
      total_min: 185,
      range_low_min: 170,
      range_high_min: 205,
    });
    expect([p.totalMin, p.rangeMin]).toEqual([185, [170, 205]]);
  });

  it('maps a workout, dating it by local day and reading numeric strings', () => {
    const start = new Date(2026, 11, 3, 7, 15).toISOString();
    const w = toWorkout({
      id: 'w',
      healthkit_id: 'hk',
      start_at: start,
      sport: null,
      healthkit_type: 'highIntensityIntervalTraining',
      duration_min: '50.5' as unknown as number,
      distance_m: null,
      avg_hr: 148,
      max_hr: 181,
      matched_session_id: null,
      manual: false,
    });
    expect([w.date, w.durationMin, w.distanceM, w.sport]).toEqual(['2026-12-03', 50.5, null, null]);
  });
});

describe('sample source', () => {
  const now = () => new Date(2026, 11, 3, 9, 0);
  it('covers any range with the sample week', async () => {
    const snap = await sampleSource(now).loadRange('2026-11-30', '2027-01-03');
    expect(snap.sessions).toHaveLength(35);
    expect(snap.race?.name).toBe('London T100');
  });

  it('finds a session by id, and nothing for a bad id', async () => {
    const src = sampleSource(now);
    expect((await src.loadSession('sample-2026-12-03'))?.session.title).toBe('Tempo run');
    expect(await src.loadSession('nope')).toBeNull();
  });

  it('has workouts, tests and a prediction history for Progress', async () => {
    const src = sampleSource(now);
    const snap = await src.loadRange('2026-10-01', '2026-12-31');
    const results = testResults(snap.sessions, snap.workouts, legOf(snap.activityTypes));
    expect(results.map((r) => [r.leg, r.date])).toEqual([
      ['swim', '2026-10-10'],
      ['run', '2026-10-15'],
      ['swim', '2026-11-21'],
      ['run', '2026-11-26'],
    ]);
    expect(snap.sessions.find((x) => x.date === '2026-12-12')).toMatchObject({ sessionType: 'test', title: 'Swim 400 m test' });
    expect((await src.loadPredictions()).length).toBe(8);
    const result = predict(snap.race!, snap.workouts, results, DEFAULT_SETTINGS, '2026-12-03');
    expect(result.missing).toEqual([]);
    expect(result.legs.swim?.source).toBe('test');
  });

  it('adds a workout by hand, matching it to the day’s session, and keeps its rating', async () => {
    const src = sampleSource(() => new Date(2026, 11, 3, 9, 0));
    const id = await src.addWorkout({ date: '2026-12-03', sport: 'run', durationMin: 48, distanceM: 9000 });
    expect((await src.loadSession('sample-2026-12-03'))?.session.status).toBe('done');
    await src.saveLog({ workoutId: id, sessionId: null, effort: 7, note: '' });
    await src.saveLog({ workoutId: id, sessionId: null, effort: 8, note: 'ok' });
    expect(await src.loadLogs([id], [])).toEqual([{ workoutId: id, sessionId: null, effort: 8, note: 'ok' }]);
  });
});
