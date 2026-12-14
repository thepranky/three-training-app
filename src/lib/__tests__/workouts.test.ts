import { describe, expect, it } from '@jest/globals';
import { activityTypes, sampleSessions } from '../../data/sample';
import type { Session, Workout } from '../../data/types';
import {
  assignableSessions,
  cleanWorkouts,
  extrasOn,
  formatDistance,
  formatPace,
  formatStartTime,
  healthTypeLabel,
  matchWorkouts,
  sportForHealthType,
  toMetres,
  toMinutes,
  workoutCode,
  workoutDate,
  workoutFacts,
  workoutFits,
} from '../workouts';

// Sample week from 30 Nov 2026 (a Monday): SWM, BRY, SPN, RUN, REST, SWM, BKE.
const week = sampleSessions('2026-11-30', '2026-12-06', '2026-11-30');
const on = (date: string) => week.find((s) => s.date === date) as Session;

function workout(id: string, date: string, healthkitType: string, extra: Partial<Workout> = {}): Workout {
  return {
    id,
    healthkitId: `hk-${id}`,
    startAt: `${date}T07:00:00`,
    date,
    sport: sportForHealthType(healthkitType),
    healthkitType,
    manual: false,
    durationMin: 45,
    distanceM: null,
    avgHr: null,
    maxHr: null,
    matchedSessionId: null,
    ...extra,
  };
}

describe('sportForHealthType', () => {
  it('maps the three sports and strength', () => {
    expect(sportForHealthType('swimming')).toBe('swim');
    expect(sportForHealthType('cycling')).toBe('bike');
    expect(sportForHealthType('running')).toBe('run');
    expect(sportForHealthType('traditionalStrengthTraining')).toBe('strength');
    expect(sportForHealthType('functionalStrengthTraining')).toBe('strength');
  });
  it('leaves classes and anything else without a sport', () => {
    expect(sportForHealthType('highIntensityIntervalTraining')).toBeNull();
    expect(sportForHealthType('walking')).toBeNull();
  });
});

describe('labels', () => {
  it('names common types and sentence-cases the rest', () => {
    expect(healthTypeLabel('cycling')).toBe('Ride');
    expect(healthTypeLabel('highIntensityIntervalTraining')).toBe('HIIT');
    expect(healthTypeLabel('mixedCardio')).toBe('Mixed cardio');
  });
  it('codes a workout by its sport', () => {
    expect(workoutCode('swim')).toBe('SWM');
    expect(workoutCode(null)).toBe('OTH');
  });
});

describe('units', () => {
  it('reads durations in seconds by default', () => {
    expect(toMinutes({ quantity: 2700, unit: 's' })).toBe(45);
    expect(toMinutes({ quantity: 1.5, unit: 'hr' })).toBe(90);
  });
  it('reads distances in metres, or null when unknown', () => {
    expect(toMetres({ quantity: 10.2, unit: 'km' })).toBeCloseTo(10200);
    expect(toMetres({ quantity: 1500, unit: 'm' })).toBe(1500);
    // What the Health library sends for a workout's total.
    expect(toMetres({ quantity: 5012, unit: 'meters' })).toBe(5012);
    expect(toMetres({ quantity: 3, unit: 'furlong' })).toBeNull();
    expect(toMetres(undefined)).toBeNull();
  });
  it('dates a workout by local day', () => {
    expect(workoutDate(new Date(2026, 11, 3, 23, 30).toISOString())).toBe('2026-12-03');
  });
});

describe('workoutFits', () => {
  it('matches a plain session only on the same sport', () => {
    expect(workoutFits({ sport: 'run', healthkitType: 'running' }, activityTypes.run)).toBe('sport');
    expect(workoutFits({ sport: 'bike', healthkitType: 'cycling' }, activityTypes.run)).toBeNull();
    expect(workoutFits({ sport: null, healthkitType: 'highIntensityIntervalTraining' }, activityTypes.run)).toBeNull();
  });
  it('lets a class take a workout of a sport it credits, or one with no sport', () => {
    expect(workoutFits({ sport: 'bike', healthkitType: 'cycling' }, activityTypes.spin)).toBe('class');
    expect(workoutFits({ sport: null, healthkitType: 'highIntensityIntervalTraining' }, activityTypes.barrys)).toBe('class');
    expect(workoutFits({ sport: 'run', healthkitType: 'running' }, activityTypes.barrys)).toBe('class');
    expect(workoutFits({ sport: 'swim', healthkitType: 'swimming' }, activityTypes.barrys)).toBeNull();
  });
  it('doesn’t take a walk or a dance for a class', () => {
    expect(workoutFits({ sport: null, healthkitType: 'walking' }, activityTypes.spin)).toBeNull();
    expect(workoutFits({ sport: null, healthkitType: 'cardioDance' }, activityTypes.barrys)).toBeNull();
  });
  it('never matches rest', () => {
    expect(workoutFits({ sport: null, healthkitType: 'highIntensityIntervalTraining' }, activityTypes.rest)).toBeNull();
  });
});

describe('cleanWorkouts', () => {
  const at = (id: string, time: string, type: string, durationMin: number, extra: Partial<Workout> = {}) =>
    workout(id, '2026-12-10', type, { startAt: `2026-12-10T${time}:00`, durationMin, distanceM: null, avgHr: null, maxHr: null, ...extra });

  it('keeps one of several copies, the one with heart rate', () => {
    const copies = [
      at('a', '07:00', 'other', 40),
      at('b', '07:00', 'traditionalStrengthTraining', 40),
      at('c', '07:00', 'traditionalStrengthTraining', 40, { avgHr: 100, maxHr: 120 }),
    ];
    expect(cleanWorkouts(copies).map((w) => w.id)).toEqual(['c']);
  });

  it('takes a missing distance from another copy, with the time it was covered in', () => {
    const [w, ...rest] = cleanWorkouts([
      at('hr', '09:00', 'running', 25, { avgHr: 150, maxHr: 170 }),
      at('gps', '09:00', 'running', 27, { distanceM: 5000 }),
    ]);
    expect(rest).toEqual([]);
    expect(w).toMatchObject({ id: 'hr', avgHr: 150, distanceM: 5000, durationMin: 27 });
  });

  it('keeps the copy that completed a session', () => {
    const cleaned = cleanWorkouts([
      at('hr', '09:00', 'running', 25, { avgHr: 150 }),
      at('matched', '09:00', 'running', 25, { matchedSessionId: 's1' }),
    ]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0]).toMatchObject({ id: 'matched', matchedSessionId: 's1', avgHr: 150 });
  });

  it('keeps workouts one after another, and a short one inside a long one', () => {
    const day = [at('a', '10:00', 'running', 20), at('b', '11:00', 'cycling', 60), at('c', '11:10', 'running', 15)];
    expect(cleanWorkouts(day).map((w) => w.id)).toEqual(['a', 'b', 'c']);
  });

  it('leaves out recordings nobody stopped, without losing the real workout', () => {
    const day = [at('runaway', '06:00', 'traditionalStrengthTraining', 1000, { avgHr: 80 }), at('real', '06:10', 'traditionalStrengthTraining', 30)];
    expect(cleanWorkouts(day).map((w) => w.id)).toEqual(['real']);
  });

  it('never drops a workout added by hand', () => {
    const day = [at('synced', '12:00', 'running', 30), at('hand', '12:00', 'swimming', 30, { manual: true })];
    expect(cleanWorkouts(day).map((w) => w.id).sort()).toEqual(['hand', 'synced']);
  });
});

describe('matchWorkouts', () => {
  it('matches by date and sport', () => {
    const matches = matchWorkouts([workout('w1', '2026-12-03', 'running')], week, activityTypes);
    expect(matches).toEqual([{ workoutId: 'w1', sessionId: on('2026-12-03').id }]);
  });

  it('matches a HIIT workout to that day’s Barry’s class', () => {
    const matches = matchWorkouts([workout('w1', '2026-12-01', 'highIntensityIntervalTraining')], week, activityTypes);
    expect(matches).toEqual([{ workoutId: 'w1', sessionId: on('2026-12-01').id }]);
  });

  it('leaves a workout with no session that fits as an extra', () => {
    expect(matchWorkouts([workout('w1', '2026-12-03', 'swimming')], week, activityTypes)).toEqual([]);
    expect(matchWorkouts([workout('w1', '2026-12-04', 'running')], week, activityTypes)).toEqual([]);
  });

  it('gives each session one workout, the earliest', () => {
    const matches = matchWorkouts(
      [
        workout('late', '2026-12-03', 'running', { startAt: '2026-12-03T18:00:00' }),
        workout('early', '2026-12-03', 'running', { startAt: '2026-12-03T06:00:00' }),
      ],
      week,
      activityTypes,
    );
    expect(matches).toEqual([{ workoutId: 'early', sessionId: on('2026-12-03').id }]);
  });

  it('prefers a same-sport session over a class on the same day', () => {
    const ride: Session = { ...on('2026-12-02'), id: 'ride', activityTypeId: 'bike', sessionType: 'endurance' };
    const day = [on('2026-12-02'), ride];
    expect(matchWorkouts([workout('w1', '2026-12-02', 'cycling')], day, activityTypes)).toEqual([
      { workoutId: 'w1', sessionId: 'ride' },
    ]);
  });

  it('skips sessions already done, skipped or taken, and workouts already matched', () => {
    const done = { ...on('2026-12-03'), status: 'done' as const };
    expect(matchWorkouts([workout('w1', '2026-12-03', 'running')], [done], activityTypes)).toEqual([]);
    const taken = workout('w0', '2026-12-03', 'running', { matchedSessionId: on('2026-12-03').id });
    expect(matchWorkouts([taken, workout('w1', '2026-12-03', 'running')], week, activityTypes)).toEqual([]);
  });
});

describe('assignableSessions', () => {
  it('offers that day’s open sessions, not rest, done or taken ones', () => {
    const swim = workout('w1', '2026-12-04', 'swimming');
    expect(assignableSessions(swim, week, new Set())).toEqual([]);
    const run = workout('w2', '2026-12-03', 'swimming');
    expect(assignableSessions(run, week, new Set()).map((s) => s.id)).toEqual([on('2026-12-03').id]);
    expect(assignableSessions(run, week, new Set([on('2026-12-03').id]))).toEqual([]);
  });
});

describe('workout facts', () => {
  it('shows swims in metres and the rest in kilometres', () => {
    expect(formatDistance(1500, 'swim')).toBe('1,500 m');
    expect(formatDistance(10240, 'run')).toBe('10.2 km');
  });
  it('gives pace per 100 m for swims and per km for runs, none for rides', () => {
    expect(formatPace({ sport: 'swim', durationMin: 35, distanceM: 1500 })).toBe('2:20 per 100 m');
    expect(formatPace({ sport: 'run', durationMin: 60.833, distanceM: 10000 })).toBe('6:05 per km');
    expect(formatPace({ sport: 'bike', durationMin: 80, distanceM: 40000 })).toBeNull();
    expect(formatPace({ sport: 'run', durationMin: 30, distanceM: null })).toBeNull();
  });
  it('lists only what was recorded', () => {
    const hiit = workout('w', '2026-12-01', 'highIntensityIntervalTraining', { avgHr: 148 });
    expect(workoutFacts(hiit)).toEqual([
      { label: 'Duration', value: '45 min' },
      { label: 'Average heart rate', value: '148 bpm' },
    ]);
  });
  it('shows the local start time', () => {
    expect(formatStartTime(new Date(2026, 11, 1, 7, 5).toISOString())).toBe('07:05');
  });
});

describe('extrasOn', () => {
  it('lists that day’s unmatched workouts, earliest first', () => {
    const late = workout('late', '2026-12-03', 'running', { startAt: '2026-12-03T18:00:00' });
    const early = workout('early', '2026-12-03', 'walking', { startAt: '2026-12-03T06:00:00' });
    const matched = workout('m', '2026-12-03', 'running', { matchedSessionId: 's' });
    const other = workout('o', '2026-12-04', 'running');
    expect(extrasOn('2026-12-03', [late, matched, other, early]).map((w) => w.id)).toEqual(['early', 'late']);
  });
});
