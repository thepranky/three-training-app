import { describe, expect, it } from '@jest/globals';
import { activityTypes, sampleSessions } from '../../data/sample';
import type { Workout } from '../../data/types';
import { countedAs, logItems } from '../log';

// Sample week from 30 Nov 2026: SWM, BRY, SPN, RUN, REST, SWM, BKE.
const week = sampleSessions('2026-11-30', '2026-12-06', '2026-12-03');
const [swim, barrys] = week;

function w(id: string, date: string, extra: Partial<Workout>): Workout {
  return {
    id,
    healthkitId: id,
    startAt: `${date}T07:00:00Z`,
    date,
    sport: null,
    healthkitType: 'highIntensityIntervalTraining',
    durationMin: 50,
    distanceM: null,
    avgHr: null,
    maxHr: null,
    matchedSessionId: null,
    manual: false,
    ...extra,
  };
}

describe('logItems', () => {
  it('tags workouts on plan, class or extra, and lists skipped sessions, newest first', () => {
    const workouts = [
      w('a', '2026-11-30', { sport: 'swim', healthkitType: 'swimming', durationMin: 40.2, distanceM: 1650, matchedSessionId: swim.id }),
      w('b', '2026-12-01', { matchedSessionId: barrys.id }),
      w('c', '2026-12-01', { sport: 'run', healthkitType: 'running', durationMin: 20, distanceM: 4000, startAt: '2026-12-01T18:00:00Z', manual: true }),
    ];
    const sessions = week.map((s) => (s.date === '2026-12-02' ? { ...s, status: 'skipped' as const } : s));
    const items = logItems(workouts, sessions, activityTypes, [
      { workoutId: 'a', sessionId: null, effort: 4, note: '' },
      { workoutId: null, sessionId: sessions[2].id, effort: null, note: 'Work ran late' },
    ]);
    expect(items.map((i) => [i.title, i.detail, i.tag])).toEqual([
      ['1Rebel spin', 'Work ran late', 'Skipped'],
      ['Run', '20 min, 4.0 km, added by hand', 'Extra'],
      ["Barry's", '50 min', 'Class'],
      ['Technique swim', '40 min, 1,650 m, effort 4', 'On plan'],
    ]);
  });
});

describe('countedAs', () => {
  it('reads a class by its credit profile and a session by its title', () => {
    expect(countedAs(barrys, activityTypes.barrys)).toBe('Run 25 min, strength 25 min');
    expect(countedAs(swim, activityTypes.swim)).toBe('Technique swim');
  });
});
