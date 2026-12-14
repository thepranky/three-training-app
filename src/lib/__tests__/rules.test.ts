import { describe, expect, it } from '@jest/globals';
import { activityTypes, phases, sampleSessions } from '../../data/sample';
import type { Session, Workout } from '../../data/types';
import { buildBlock } from '../block';
import { SEASON } from '../season';
import {
  checkWeek,
  creditedMinutes,
  easeOffer,
  easySteps,
  isHard,
  tallyWeek,
  weekTargets,
  type WeekCheckInput,
} from '../rules';

// Sample week from Monday 30 Nov 2026: SWM, BRY, SPN, RUN tempo, REST, SWM, BKE.
// Minutes: swim 47, Barry's 50 (25 run, 25 strength), spin 45, tempo 48, swim 47, ride 75.
const MONDAY = '2026-11-30';
const THURSDAY = '2026-12-03';
const plan = (today: string) => sampleSessions(MONDAY, '2026-12-06', today);
const original = plan(MONDAY);
const phase = phases[0];
const on = (list: Session[], date: string) => list.find((s) => s.date === date) as Session;
const edit = (list: Session[], date: string, patch: Partial<Session>) =>
  list.map((s) => (s.date === date ? { ...s, ...patch } : s));

function input(today: string, sessions: Session[] = plan(today), extra: Partial<WeekCheckInput> = {}): WeekCheckInput {
  return { monday: MONDAY, today, sessions, original, workouts: [], activityTypes, phase, ...extra };
}

describe('hard sessions and credit', () => {
  it('counts hard classes and tempo or interval sessions as hard', () => {
    expect(isHard(on(original, '2026-12-01'), activityTypes.barrys)).toBe(true);
    expect(isHard(on(original, THURSDAY), activityTypes.run)).toBe(true);
    expect(isHard(on(original, '2026-12-06'), activityTypes.bike)).toBe(false);
  });
  it('credits a class by its profile and a session by its sport', () => {
    expect(creditedMinutes(on(original, '2026-12-01'), activityTypes.barrys)).toEqual({ run: 25, strength: 25 });
    expect(creditedMinutes(on(original, THURSDAY), activityTypes.run)).toEqual({ run: 48 });
    expect(creditedMinutes(on(original, '2026-12-04'), activityTypes.rest)).toEqual({});
  });
  it('uses the recorded workout’s length once there is one', () => {
    const w = { durationMin: 52 } as Workout;
    expect(creditedMinutes(on(original, THURSDAY), activityTypes.run, w)).toEqual({ run: 52 });
  });
});

describe('weekTargets', () => {
  it('takes each sport’s hours and the hard cap from the week as first planned', () => {
    const t = weekTargets(MONDAY, original, activityTypes, phase);
    expect(t.hours.swim).toBeCloseTo(94 / 60);
    expect(t.hours.bike).toBeCloseTo(120 / 60);
    expect(t.hours.run).toBeCloseTo(73 / 60);
    expect(t.hours.strength).toBeCloseTo(25 / 60);
    expect([t.hardCap, t.restDays]).toEqual([3, 1]);
  });
  it('uses the phase’s hard cap when it sets one', () => {
    const capped = { ...phase, weeklyTargets: { ...phase.weeklyTargets, hardSessionCap: 2 } };
    expect(weekTargets(MONDAY, original, activityTypes, capped).hardCap).toBe(2);
  });
});

describe('tallyWeek', () => {
  it('splits done from still planned, and counts rest days', () => {
    const t = tallyWeek(MONDAY, plan(THURSDAY), [], activityTypes, THURSDAY);
    expect(t.done.swim).toBeCloseTo(47 / 60);
    expect(t.done.run).toBeCloseTo(25 / 60);
    expect(t.projected.run).toBeCloseTo(73 / 60);
    expect([t.hardDone, t.hardTotal, t.restDays]).toEqual([2, 3, 1]);
  });
  it('drops skipped sessions and past ones not done, and adds extra workouts', () => {
    const sessions = edit(plan(THURSDAY), '2026-12-05', { status: 'skipped' });
    const extra = { date: '2026-12-02', sport: 'run', durationMin: 30, matchedSessionId: null } as Workout;
    const t = tallyWeek(MONDAY, sessions, [extra], activityTypes, THURSDAY);
    expect(t.projected.swim).toBeCloseTo(47 / 60);
    expect(t.done.run).toBeCloseTo(55 / 60);
  });
});

describe('checkWeek: easing a hard session', () => {
  it('suggests the canvas fix: Barry’s and spin done, Barry’s covered the run intervals', () => {
    const [first] = checkWeek(input(THURSDAY));
    expect(first.text).toBe(
      "Barry's and 1Rebel spin were both hard, and Barry's covered your run intervals. Make Thursday an easy run?",
    );
    expect(first.dismissLabel).toBe('Keep tempo');
    expect(first.accept?.label).toBe('Make it easy');
    expect(first.accept?.sessionId).toBe(on(original, THURSDAY).id);
    expect(first.accept?.patch).toMatchObject({ sessionType: 'easy', title: 'Easy run', load: 17.2 });
  });

  it('speaks of classes still to come in the present tense', () => {
    expect(checkWeek(input(MONDAY))[0].text).toBe(
      "Barry's and 1Rebel spin are both hard, and Barry's covers your run intervals. Make Thursday an easy run?",
    );
  });

  it('adds the hard cap as a reason when the week goes over it', () => {
    const sessions = edit(plan(THURSDAY), '2026-12-06', { activityTypeId: 'hyrox', sessionType: 'class', title: 'Hyrox class', isAnchor: false });
    expect(checkWeek(input(THURSDAY, sessions))[0].text).toContain('that’s 4 hard sessions against a cap of 3');
  });

  it('never eases an anchor or a session already done', () => {
    const anchored = edit(plan(THURSDAY), THURSDAY, { isAnchor: true });
    expect(checkWeek(input(THURSDAY, anchored)).some((s) => s.id.startsWith('ease:'))).toBe(false);
    const done = edit(plan(THURSDAY), THURSDAY, { status: 'done' });
    expect(checkWeek(input(THURSDAY, done)).some((s) => s.id.startsWith('ease:'))).toBe(false);
  });

  it('leaves a hard session alone when nothing around it is hard', () => {
    const calm = edit(edit(plan(MONDAY), '2026-12-01', { status: 'skipped' }), '2026-12-02', { status: 'skipped' });
    expect(checkWeek(input(MONDAY, calm)).some((s) => s.id.startsWith('ease:'))).toBe(false);
  });
});

describe('checkWeek: anchors', () => {
  it('offers a skipped anchor a make-up slot in a flexible, easy session later in the week', () => {
    let sessions = edit(plan(MONDAY), MONDAY, { status: 'skipped' });
    sessions = edit(sessions, THURSDAY, { sessionType: 'easy', title: 'Easy run' });
    const s = checkWeek(input(MONDAY, sessions)).find((x) => x.id.startsWith('anchor:'));
    expect(s?.text).toBe('You skipped Monday’s Technique swim. Swap it in for Thursday’s Easy run?');
    expect(s?.accept?.patch).toMatchObject({ activityTypeId: 'swim', isAnchor: true, title: 'Technique swim' });
  });

  it('says so when no slot is free, without changing anything', () => {
    const sessions = edit(plan(MONDAY), MONDAY, { status: 'skipped' });
    const s = checkWeek(input(MONDAY, sessions)).find((x) => x.id.startsWith('anchor:'));
    expect(s?.accept).toBeUndefined();
    expect(s?.text).toContain('no free slot');
  });
});

describe('checkWeek: hours, rest and patterns', () => {
  it('flags a sport set to finish well under its hours', () => {
    const sessions = edit(plan(THURSDAY), '2026-12-05', { status: 'skipped' });
    const s = checkWeek(input(THURSDAY, sessions)).find((x) => x.id.startsWith('hours:'));
    expect(s?.text).toBe('Swim is set for 0.8 of 1.6 hours this week.');
  });

  it('flags a week with no rest day', () => {
    const sessions = edit(plan(THURSDAY), '2026-12-04', { activityTypeId: 'run', sessionType: 'easy', title: 'Easy run' });
    expect(checkWeek(input(THURSDAY, sessions)).some((x) => x.text.includes('no rest day'))).toBe(true);
  });

  it('notes a pattern of missed runs over two weeks, not a single miss', () => {
    const run = (date: string, status: Session['status']): Session => ({ ...on(original, THURSDAY), id: `r-${date}`, date, status });
    const missed = [run('2026-11-20', 'planned'), run('2026-11-24', 'skipped'), run('2026-11-26', 'done'), run('2026-11-28', 'planned')];
    const s = checkWeek(input(THURSDAY, [...missed, ...plan(THURSDAY)])).find((x) => x.id.startsWith('pattern:'));
    expect(s?.text).toBe('You’ve missed 3 of 4 runs in the last two weeks. If that keeps up, lower the run target for the rest of the phase.');
    const once = [run('2026-11-24', 'skipped'), run('2026-11-26', 'done'), run('2026-11-28', 'done')];
    expect(checkWeek(input(THURSDAY, [...once, ...plan(THURSDAY)])).some((x) => x.id.startsWith('pattern:'))).toBe(false);
  });

  it('has nothing to say about a finished week', () => {
    expect(checkWeek(input('2026-12-07'))).toEqual([]);
  });
});

describe('easySteps', () => {
  it('keeps the length with a warm-up and cool-down', () => {
    expect(easySteps(48)).toEqual({
      mainLabel: '28 min easy',
      blocks: [
        { part: 'warmup', durationMin: 10, effort: 3 },
        { part: 'main', durationMin: 28, effort: 4 },
        { part: 'cooldown', durationMin: 10, effort: 3 },
      ],
    });
    expect(easySteps(20).blocks).toEqual([{ part: 'main', durationMin: 20, effort: 4 }]);
  });
});

describe('in the season', () => {
  const idOf = { SWM: 'swim', BKE: 'bike', RUN: 'run', STR: 'gym', REST: 'rest' } as const;
  const january: Session[] = buildBlock(SEASON[0], []).map(({ code, ...s }) => ({
    ...s, id: `jan-${s.date}`, activityTypeId: idOf[code], status: 'planned', source: 'generated',
  }));
  const hyrox: Session = {
    id: 'hyrox', date: '2027-01-14', activityTypeId: 'hyrox', sessionType: 'class', title: 'Hyrox class', purpose: '', steps: null,
    load: 48, isAnchor: false, status: 'planned', source: 'me',
  };

  it('takes the hard cap from the month, even in a week with nothing hard planned', () => {
    expect(weekTargets('2027-01-04', january, activityTypes, phases[1]).hardCap).toBe(1);
  });
  it('finds nothing to fix in January as first planned', () => {
    for (const monday of ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']) {
      const sessions = january.map((s) => (s.date < monday ? { ...s, status: 'done' as const } : s));
      expect(checkWeek({ monday, today: monday, sessions, original: january, workouts: [], activityTypes, phase: phases[1] })).toEqual([]);
    }
  });
  it('offers the same from the Add sheet, on whichever day the class is', () => {
    const offer = easeOffer(hyrox, january, activityTypes, '2027-01-11');
    expect(offer).toMatchObject({ sessionId: 'jan-2027-01-12', label: 'Make Tuesday’s run easy', patch: { sessionType: 'easy' } });
  });
  it('offers it in a month that allows a second hard session too', () => {
    const march: Session[] = buildBlock(SEASON[2], []).map(({ code, ...s }) => ({
      ...s, id: `${code}-${s.date}`, activityTypeId: idOf[code], status: 'planned', source: 'generated',
    }));
    expect(easeOffer({ ...hyrox, date: '2027-03-04' }, march, activityTypes, '2027-03-01')?.sessionId).toBe('SWM-2027-03-02');
  });
  it('has nothing to offer once the hard run is done, or for a class that isn’t hard', () => {
    const done = january.map((s) => ({ ...s, status: 'done' as const }));
    expect(easeOffer(hyrox, done, activityTypes, '2027-01-13')).toBeNull();
    expect(easeOffer({ ...hyrox, activityTypeId: 'gym', sessionType: 'strength' }, january, activityTypes, '2027-01-11')).toBeNull();
  });
  it('has no hard cap in a week with no plan', () => {
    expect(checkWeek({
      monday: '2026-12-14', today: '2026-12-14', sessions: [{ ...hyrox, date: '2026-12-16' }], original: [], workouts: [], activityTypes, phase,
    })).toEqual([]);
  });
  it('offers to ease the planned hard run when I add a Hyrox class', () => {
    const [first] = checkWeek({
      monday: '2027-01-11', today: '2027-01-11', sessions: [...january, hyrox], original: january, workouts: [], activityTypes, phase: phases[1],
    });
    expect(first.id).toBe('ease:jan-2027-01-12');
    expect(first.accept?.patch.sessionType).toBe('easy');
  });
});
