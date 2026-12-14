import { describe, expect, it } from '@jest/globals';
import { activityTypes, buildSampleData, phaseOn, phases } from '../../data/sample';
import type { Session } from '../../data/types';
import { addDays, daysBetween, daysLeftInMonth, formatDayShort, mondayOf } from '../dates';
import { classLoad, classMinutes, stepsLoad } from '../load';
import { formatRaceTime, formatSleep, formatWeeklyChange, goalPercent } from '../format';
import { intensityOf, shapeBlocks, shapeDescription } from '../shape';
import { buildWeek, weekCount } from '../week';

describe('dates', () => {
  it('counts days to the race the way the Today design does', () => {
    expect(daysBetween('2026-12-03', '2027-08-21')).toBe(261);
  });

  it('is unaffected by the clocks changing', () => {
    expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2);
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
  });

  it('finds the Monday of a week', () => {
    expect(mondayOf('2026-12-03')).toBe('2026-11-30');
    expect(mondayOf('2026-11-30')).toBe('2026-11-30');
    expect(mondayOf('2026-12-06')).toBe('2026-11-30');
  });

  it('formats the date line', () => {
    expect(formatDayShort('2026-12-03')).toBe('Thu 3 Dec');
  });

  it('counts days left in the month', () => {
    expect(daysLeftInMonth('2026-12-03')).toBe(28);
    expect(daysLeftInMonth('2027-02-28')).toBe(0);
  });

  it('adds days across a month end', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
  });
});

describe('format', () => {
  it('formats race times as h:mm', () => {
    expect(formatRaceTime(185)).toBe('3:05');
    expect(formatRaceTime(170)).toBe('2:50');
  });

  it('formats sleep', () => {
    expect(formatSleep(440)).toBe('7h 20m');
  });

  it('caps goal progress at 100 and rounds down', () => {
    expect(goalPercent(1100, 1500)).toBe(73);
    expect(goalPercent(1600, 1500)).toBe(100);
    expect(goalPercent(1, 0)).toBe(0);
  });

  it('shows the weekly change with an arrow', () => {
    expect(formatWeeklyChange(-4)).toBe('↓ 4 min');
    expect(formatWeeklyChange(2)).toBe('↑ 2 min');
    expect(formatWeeklyChange(0)).toBe('No change');
  });
});

describe('workout shape', () => {
  it('maps effort to three fill strengths', () => {
    expect(intensityOf(3)).toBe('easy');
    expect(intensityOf(5)).toBe('steady');
    expect(intensityOf(8)).toBe('hard');
  });

  it('describes a session in words', () => {
    const steps = {
      mainLabel: '3 × 8 min tempo',
      blocks: [
        { part: 'warmup' as const, durationMin: 10, effort: 3 },
        { part: 'main' as const, durationMin: 8, effort: 8 },
        { part: 'main' as const, durationMin: 0, effort: 8 },
        { part: 'cooldown' as const, durationMin: 10, effort: 3 },
      ],
    };
    expect(shapeDescription(steps)).toBe('Workout: 10 minute warm-up, 3 × 8 min tempo, 10 minute cool-down');
    expect(shapeBlocks(steps)).toHaveLength(3);
  });
});

describe('week strip', () => {
  const today = '2026-12-03';
  const data = buildSampleData(new Date(2026, 11, 3, 9));

  it('matches the Today design on Thu 3 Dec', () => {
    const week = buildWeek(today, data.sessions, activityTypes);
    expect(week.map((d) => d.letter).join('')).toBe('MTWTFSS');
    expect(week.map((d) => d.code)).toEqual(['SWM', 'BRY', 'SPN', 'RUN', 'REST', 'SWM', 'BKE']);
    expect(week.map((d) => d.isDone)).toEqual([true, true, true, false, false, false, false]);
    expect(week.filter((d) => d.isToday).map((d) => d.date)).toEqual([today]);
    expect(weekCount(week)).toEqual({ done: 3, planned: 6 });
  });

  it('treats a day with no session, or only a skipped one, as rest', () => {
    const skipped: Session = { ...data.sessions[0], status: 'skipped' };
    const week = buildWeek(today, [skipped], activityTypes);
    expect(week[0].isRest).toBe(true);
    expect(week[0].code).toBe('REST');
  });
});

describe('phases', () => {
  it('finds the phase for a date', () => {
    expect(phaseOn('2026-12-03', phases)?.name).toBe('Pre-season');
    expect(phaseOn('2027-05-01', phases)?.name).toBe('Build');
    expect(phaseOn('2026-11-30', phases)).toBeUndefined();
  });
});

describe('load', () => {
  it('is minutes × effort / 10 over the steps', () => {
    const tempo = buildSampleData(new Date(2026, 11, 3, 9)).sessions.find((s) => s.date === '2026-12-03');
    expect(tempo?.steps && stepsLoad(tempo.steps)).toBeCloseTo(26.4);
  });

  it('credits a class its minutes at an assumed effort', () => {
    expect(classMinutes(activityTypes.barrys)).toBe(50);
    expect(classLoad(activityTypes.barrys)).toBe(40);
    expect(classLoad(activityTypes.spin)).toBe(36);
    expect(classLoad(activityTypes.rest)).toBe(0);
  });
});
