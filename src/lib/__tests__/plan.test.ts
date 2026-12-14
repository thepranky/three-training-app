import { describe, expect, it } from '@jest/globals';
import { buildWeek, weekCount } from '../week';
import { activityTypes, phases, sampleSessions } from '../../data/sample';
import type { Prediction, Session, SessionSteps } from '../../data/types';
import { addMonths, formatDayMonth, formatMonthYear, lastOfMonth } from '../dates';
import { formatGoalValue, formatSavedAt, goalMet, goalPercent, goalProgress } from '../format';
import {
  goalFor,
  unfilledBlock,
  trainingOn,
  monthGrid,
  peakEffort,
  planDay,
  planWeek,
  seasonBar,
  sessionMinutes,
  statusLabel,
  stepRows,
  weekOfPhase,
  weeklyPredictionChange,
} from '../plan';

const tempo: SessionSteps = {
  mainLabel: '3 × 8 min tempo',
  blocks: [
    { part: 'warmup', durationMin: 10, effort: 3 },
    { part: 'main', durationMin: 8, effort: 8 },
    { part: 'main', durationMin: 2, effort: 3 },
    { part: 'main', durationMin: 8, effort: 8 },
    { part: 'main', durationMin: 2, effort: 3 },
    { part: 'main', durationMin: 8, effort: 8 },
    { part: 'cooldown', durationMin: 10, effort: 3 },
  ],
};

function session(over: Partial<Session>): Session {
  return {
    id: 's',
    date: '2026-12-03',
    activityTypeId: 'run',
    sessionType: 'tempo',
    title: 'Tempo run',
    purpose: '',
    steps: tempo,
    load: 0,
    isAnchor: false,
    status: 'planned',
    source: 'generated',
    ...over,
  };
}

function prediction(daysAgo: number, totalMin: number): Prediction {
  const t = new Date(Date.UTC(2026, 11, 10) - daysAgo * 86_400_000).toISOString();
  return { timestamp: t, legs: { swimMin: 0, t1Min: 0, bikeMin: 0, t2Min: 0, runMin: 0 }, totalMin, rangeMin: [0, 0] };
}

describe('dates for the Plan screen', () => {
  it('formats months and days', () => {
    expect(formatMonthYear('2026-12-14')).toBe('December 2026');
    expect(formatDayMonth('2026-11-30')).toBe('30 Nov');
    expect(addMonths('2026-12-14', 1)).toBe('2027-01-01');
    expect(addMonths('2027-01-31', -1)).toBe('2026-12-01');
    expect(lastOfMonth('2027-02-10')).toBe('2027-02-28');
  });
});

describe('session minutes', () => {
  it('comes from steps, or a class’s credited minutes', () => {
    expect(sessionMinutes(session({}), activityTypes.run)).toBe(48);
    expect(sessionMinutes(session({ steps: null, sessionType: 'class', activityTypeId: 'barrys' }), activityTypes.barrys)).toBe(50);
    expect(sessionMinutes(session({ steps: null, sessionType: 'rest' }), activityTypes.rest)).toBe(0);
  });
});

describe('plan days', () => {
  const today = '2026-12-03';
  it('labels status: done, today, planned, rest', () => {
    const week = planWeek('2026-11-30', sampleSessions('2026-11-30', '2026-12-06', today), activityTypes, today);
    expect(week.map((d) => d.code)).toEqual(['SWM', 'BRY', 'SPN', 'RUN', 'REST', 'SWM', 'BKE']);
    expect(week.map((d) => d.status)).toEqual(['done', 'done', 'done', 'today', 'rest', 'planned', 'planned']);
    expect(week.map((d) => d.isKey)).toEqual([true, false, false, false, false, true, true]);
    expect(week[4].title).toBe('Rest day');
    expect(week[1].minutes).toBe(50);
    expect(statusLabel('rest')).toBe('');
  });

  it('keeps done and skipped over today', () => {
    expect(planDay(today, [session({ status: 'done' })], activityTypes, today).status).toBe('done');
    expect(planDay(today, [session({ status: 'skipped' })], activityTypes, today).status).toBe('skipped');
    expect(planDay('2026-12-04', [session({ date: '2026-12-04', status: 'suggested' })], activityTypes, today).status).toBe('suggested');
  });

  it('shows the training session when a day also has a rest entry', () => {
    const day = planDay(today, [session({ id: 'r', sessionType: 'rest', activityTypeId: 'rest' }), session({ id: 't' })], activityTypes, today);
    expect(day.session?.id).toBe('t');
  });

  it('treats a day with nothing planned as rest', () => {
    const day = planDay(today, [], activityTypes, today);
    expect([day.status, day.code, day.session]).toEqual(['rest', 'REST', undefined]);
  });
});

describe('phases and the season bar', () => {
  it('counts weeks from the week the phase starts in', () => {
    const pre = phases[0];
    expect(weekOfPhase(pre, '2026-12-01')).toBe(1);
    expect(weekOfPhase(pre, '2026-12-06')).toBe(1);
    expect(weekOfPhase(pre, '2026-12-07')).toBe(2);
  });

  it('sizes phases by length and marks the current one', () => {
    const bar = seasonBar(phases, '2026-12-10');
    expect(bar.map((s) => s.short)).toEqual(['Pre', 'Base', 'Break', 'Build', 'Peak', 'T']);
    expect(bar.map((s) => s.days)).toEqual([31, 87, 28, 56, 49, 14]);
    expect(bar.filter((s) => s.current).map((s) => s.name)).toEqual(['Pre-season']);
  });
});

describe('month grid', () => {
  it('runs Monday to Sunday over whole weeks', () => {
    const dec = monthGrid('2026-12-01');
    expect([dec.from, dec.to, dec.dates.length]).toEqual(['2026-11-30', '2027-01-03', 35]);
    const feb = monthGrid('2027-02-01');
    expect([feb.from, feb.to, feb.dates.length]).toEqual(['2027-02-01', '2027-02-28', 28]);
  });
});

describe('two sessions on a day', () => {
  const at = (id: string, activityTypeId: string, patch: Partial<Session> = {}): Session => ({
    id, date: '2027-02-06', activityTypeId, sessionType: 'easy', title: id, purpose: '', steps: null, load: 0,
    isAnchor: false, status: 'planned', source: 'generated', ...patch,
  });
  const ride = at('ride', 'bike', { isAnchor: true });
  const run = at('run', 'run');
  const day = (sessions: Session[]) => planDay('2027-02-06', sessions, activityTypes, '2027-02-06');

  it('puts the key session first, whatever order they load in', () => {
    expect(trainingOn('2027-02-06', [run, ride]).map((s) => s.id)).toEqual(['ride', 'run']);
    expect(day([run, ride]).session?.id).toBe('ride');
  });
  it('is done only when both are', () => {
    const half = [{ ...ride, status: 'done' as const }, run];
    expect([day(half).status, day(half).more]).toEqual(['today', 1]);
    expect(day(half.map((s) => ({ ...s, status: 'done' as const }))).status).toBe('done');
    const week = buildWeek('2027-02-06', half, activityTypes);
    expect(week[5]).toMatchObject({ codes: ['BKE', 'RUN'], isDone: false });
    expect(weekCount(week)).toEqual({ done: 1, planned: 2 });
  });
  it('reads as done when the key session was skipped and the other done', () => {
    expect(day([{ ...ride, status: 'skipped' }, { ...run, status: 'done' }])).toMatchObject({ status: 'done', code: 'RUN', more: 1 });
  });
  it('leaves a skipped one out of the count', () => {
    const week = buildWeek('2027-02-06', [{ ...ride, status: 'done' }, { ...run, status: 'skipped' }], activityTypes);
    expect(week[5].isDone).toBe(true);
    expect(weekCount(week)).toEqual({ done: 1, planned: 1 });
  });
});

describe('a month that isn’t filled in yet', () => {
  const session = { date: '2027-02-03', sessionType: 'easy' } as Session;
  it('is found by its week', () => {
    expect(unfilledBlock('2027-02-01', [], '2027-01-10')?.name).toBe('February');
  });
  it('isn’t once it has planned sessions, when the week has passed, or before the season', () => {
    expect(unfilledBlock('2027-02-01', [session], '2027-01-10')).toBeUndefined();
    expect(unfilledBlock('2027-02-01', [], '2027-02-08')).toBeUndefined();
    expect(unfilledBlock('2026-12-14', [], '2026-12-14')).toBeUndefined();
  });
});

describe('goals', () => {
  it('finds the month’s goal', () => {
    const goals = [{ id: 'g', month: '2026-12-01', kind: 'distance', sport: 'swim', description: 'x', target: 1500, currentBest: null } as const];
    expect(goalFor('2026-12-20', [...goals])?.target).toBe(1500);
    expect(goalFor('2027-01-02', [...goals])).toBeUndefined();
  });

  it('follows the month of the season, which can start in the calendar month before', () => {
    const june = { id: 'j', month: '2027-06-01', kind: 'count', sport: 'swim', description: 'x', target: 1, currentBest: null } as const;
    expect(goalFor('2027-05-24', [june])?.id).toBe('j');
    expect(goalFor('2027-06-21', [june])).toBeUndefined();
  });

  it('measures progress in the goal’s direction', () => {
    expect(goalProgress('distance', 1500, 1100)).toBeCloseTo(0.733, 3);
    expect(goalProgress('distance', 1500, null)).toBe(0);
    expect(goalProgress('pace', 120, 150)).toBe(0.8);
    expect(goalMet('pace', 120, 118)).toBe(true);
    expect(goalMet('distance', 1500, 1400)).toBe(false);
    expect(goalPercent(null, 1500)).toBe(0);
  });

  it('formats values in their own units', () => {
    expect(formatGoalValue('distance', 'swim', 1100)).toBe('1,100 m');
    expect(formatGoalValue('distance', 'bike', 42000)).toBe('42 km');
    expect(formatGoalValue('distance', 'run', 8500)).toBe('8.5 km');
    expect(formatGoalValue('pace', 'swim', 125)).toBe('2:05');
    expect(formatGoalValue('count', 'strength', 8)).toBe('8');
  });
});

describe('predicted time', () => {
  it('compares with the latest prediction at least a week older', () => {
    expect(weeklyPredictionChange([prediction(0, 185), prediction(3, 186), prediction(7, 189), prediction(14, 195)])).toBe(-4);
    expect(weeklyPredictionChange([prediction(0, 185), prediction(3, 186)])).toBeNull();
    expect(weeklyPredictionChange([])).toBeNull();
  });
});

describe('steps', () => {
  it('reads a repeat set as one row', () => {
    expect(stepRows(tempo)).toEqual([
      { label: 'Warm-up', minutes: 10, detail: 'Effort 3 of 10' },
      { label: 'Main set', minutes: 28, detail: '3 × 8 min at effort 8, 2 min easy between' },
      { label: 'Cool-down', minutes: 10, detail: 'Effort 3 of 10' },
    ]);
    expect(peakEffort(tempo)).toBe(8);
  });

  it('falls back to the effort range for a steady main set', () => {
    const ride: SessionSteps = { mainLabel: '55 min steady', blocks: [{ part: 'main', durationMin: 55, effort: 6 }] };
    expect(stepRows(ride)).toEqual([{ label: 'Main set', minutes: 55, detail: '55 min steady, effort 6 of 10' }]);
  });
});

describe('saved time', () => {
  it('shows the time today, the day otherwise', () => {
    const now = new Date(2026, 11, 3, 18, 0);
    expect(formatSavedAt(new Date(2026, 11, 3, 8, 4).toISOString(), now)).toBe('08:04');
    expect(formatSavedAt(new Date(2026, 11, 1, 21, 30).toISOString(), now)).toBe('Tue 1 Dec 21:30');
  });
});
