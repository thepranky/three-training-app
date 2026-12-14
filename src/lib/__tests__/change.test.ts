import { describe, expect, it } from '@jest/globals';
import { activityTypes, phases, sampleSessions } from '../../data/sample';
import type { Session } from '../../data/types';
import {
  changeCheck,
  changeLabel,
  changeWrites,
  chooseWhat,
  draftFrom,
  futureMatches,
  mainLabelFor,
  moveDays,
  patchFor,
  sameSteps,
  presetsFor,
  shortName,
  titleFor,
  whatOptions,
  type WeekCheckContext,
} from '../change';
import { totalMinutes } from '../shape';

// Sample week from Monday 30 Nov 2026: SWM, BRY, SPN, RUN tempo (48 min), REST, SWM, BKE.
const MONDAY = '2026-11-30';
const TODAY = '2026-12-01';
const week = sampleSessions(MONDAY, '2026-12-06', TODAY);
const on = (date: string) => week.find((s) => s.date === date) as Session;
const tempo = on('2026-12-03');
const ctx: WeekCheckContext = { monday: MONDAY, today: TODAY, week, original: week, activityTypes, phase: phases[0] };

describe('names and labels', () => {
  it('titles a session by sport and type', () => {
    expect(titleFor(activityTypes.run, 'easy')).toBe('Easy run');
    expect(titleFor(activityTypes.run, 'intervals')).toBe('Run intervals');
    expect(titleFor(activityTypes.bike, 'endurance')).toBe('Endurance ride');
    expect(titleFor(activityTypes.swim, 'technique')).toBe('Technique swim');
    expect(titleFor(activityTypes.barrys, 'class')).toBe("Barry's");
  });
  it('labels a main set by its repeats, or its length', () => {
    expect(mainLabelFor('tempo', tempo.steps!.blocks)).toBe('3 × 8 min tempo');
    expect(mainLabelFor('easy', [{ part: 'main', durationMin: 28, effort: 4 }])).toBe('28 min easy');
  });
  it('shortens class names for chips', () => {
    expect(shortName(activityTypes.spin)).toBe('1Rebel');
    expect(shortName(activityTypes.hyrox)).toBe('Hyrox');
    expect(shortName(activityTypes.gym)).toBe('Gym');
  });
});

describe('presets', () => {
  it('has the brief’s tempo presets', () => {
    expect(presetsFor('run', 'tempo').map((p) => p.label)).toEqual(['3 × 8 min', '2 × 12 min', '5 × 5 min']);
    const [three] = presetsFor('run', 'tempo');
    expect(totalMinutes(three.steps)).toBe(48);
    expect(three.steps.mainLabel).toBe('3 × 8 min tempo');
  });
  it('matches a preset however the database orders the keys', () => {
    const [three] = presetsFor('run', 'tempo');
    const fromDb = { mainLabel: three.steps.mainLabel, blocks: three.steps.blocks.map((b) => ({ effort: b.effort, durationMin: b.durationMin, part: b.part })) };
    expect(sameSteps(three.steps, fromDb)).toBe(true);
    expect(sameSteps(three.steps, presetsFor('run', 'tempo')[1].steps)).toBe(false);
    expect(sameSteps(null, null)).toBe(true);
    expect(sameSteps(three.steps, null)).toBe(false);
  });
  it('gives steady types lengths, and classes none', () => {
    expect(presetsFor('run', 'easy').map((p) => p.label)).toEqual(['30 min', '40 min', '50 min']);
    expect(presetsFor(null, 'class')).toEqual([]);
  });
});

describe('what a session can become', () => {
  it('offers the canvas choices for a run', () => {
    expect(whatOptions(tempo, activityTypes).map((o) => o.label)).toEqual([
      'Easy run',
      'Tempo',
      'Intervals',
      'Long',
      'Test',
      "Barry's",
      'Hyrox',
      '1Rebel',
      'Gym',
    ]);
  });
  it('offers each sport’s easy session for a class', () => {
    expect(whatOptions(on('2026-12-01'), activityTypes).slice(0, 3).map((o) => o.label)).toEqual([
      'Easy swim',
      'Easy ride',
      'Easy run',
    ]);
  });
  it('keeps the length when switching to a steady type', () => {
    const easy = whatOptions(tempo, activityTypes)[0];
    const d = chooseWhat(draftFrom(tempo), easy, tempo, activityTypes);
    expect(totalMinutes(d.steps!)).toBe(48);
    expect(d.steps!.mainLabel).toBe('28 min easy');
  });
  it('drops the steps for a class and restores them when switching back', () => {
    const options = whatOptions(tempo, activityTypes);
    const barrys = options.find((o) => o.label === "Barry's")!;
    const back = options.find((o) => o.label === 'Tempo')!;
    const asClass = chooseWhat(draftFrom(tempo), barrys, tempo, activityTypes);
    expect(asClass.steps).toBeNull();
    expect(chooseWhat(asClass, back, tempo, activityTypes).steps).toBe(tempo.steps);
  });
});

describe('patchFor and changeLabel', () => {
  it('changes nothing for an untouched draft', () => {
    expect(patchFor(tempo, draftFrom(tempo), activityTypes)).toEqual({});
    expect(changeLabel(tempo, draftFrom(tempo), activityTypes)).toBe('No changes');
  });
  it('makes it an easy run: new type, title, steps and load', () => {
    const d = chooseWhat(draftFrom(tempo), whatOptions(tempo, activityTypes)[0], tempo, activityTypes);
    expect(patchFor(tempo, d, activityTypes)).toMatchObject({ sessionType: 'easy', title: 'Easy run', load: 17.2 });
    expect(changeLabel(tempo, d, activityTypes)).toBe('Make it an easy run');
  });
  it('names a move, a swap for a class, a new length and a skip', () => {
    expect(changeLabel(tempo, { ...draftFrom(tempo), date: '2026-12-04' }, activityTypes)).toBe('Move to Friday');
    const barrys = whatOptions(tempo, activityTypes).find((o) => o.label === "Barry's")!;
    expect(changeLabel(tempo, chooseWhat(draftFrom(tempo), barrys, tempo, activityTypes), activityTypes)).toBe("Swap for Barry's");
    expect(changeLabel(tempo, { ...draftFrom(tempo), steps: presetsFor('run', 'tempo')[1].steps }, activityTypes)).toBe('Make it 47 min');
    expect(changeLabel(tempo, { ...draftFrom(tempo), skip: true }, activityTypes)).toBe('Skip it');
    expect(changeLabel(tempo, { ...draftFrom(tempo), skip: true, date: '2026-12-04' }, activityTypes)).toBe('Skip it');
  });
  it('says Save changes for several changes at once', () => {
    const d = { ...chooseWhat(draftFrom(tempo), whatOptions(tempo, activityTypes)[0], tempo, activityTypes), date: '2026-12-04' };
    expect(changeLabel(tempo, d, activityTypes)).toBe('Save changes');
  });
  it('recalculates load for hand-edited steps', () => {
    const blocks = [{ part: 'main' as const, durationMin: 30, effort: 5 }];
    const p = patchFor(tempo, { ...draftFrom(tempo), steps: { mainLabel: '', blocks } }, activityTypes);
    expect(p).toMatchObject({ load: 15, steps: { mainLabel: '30 min tempo', blocks } });
  });
});

describe('changeWrites', () => {
  it('makes up a skipped anchor in the first flexible, easy session after it', () => {
    let w = sampleSessions(MONDAY, '2026-12-06', MONDAY);
    w = w.map((s) => (s.date === '2026-12-03' ? { ...s, sessionType: 'easy' as const, title: 'Easy run' } : s));
    const swim = w[0];
    const writes = changeWrites(swim, { ...draftFrom(swim), skip: true }, w, [], activityTypes, phases[0], MONDAY);
    expect(writes).toEqual([
      { sessionId: swim.id, patch: { status: 'skipped' } },
      { sessionId: w[3].id, patch: expect.objectContaining({ activityTypeId: 'swim', isAnchor: true }) },
    ]);
  });
  it('leaves the slot alone when make-up is turned off', () => {
    const swim = sampleSessions(MONDAY, MONDAY, MONDAY)[0];
    const writes = changeWrites(swim, { ...draftFrom(swim), skip: true, makeUp: false }, week, [], activityTypes, phases[0], MONDAY);
    expect(writes).toHaveLength(1);
  });
  it('applies to future Thursdays in the phase, keeping the move in days', () => {
    const later = sampleSessions('2026-12-07', '2027-01-10', TODAY);
    const matches = futureMatches(tempo, later, phases[0]);
    expect(matches.map((m) => m.date)).toEqual(['2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31']);
    const writes = changeWrites(tempo, { ...draftFrom(tempo), date: '2026-12-04', applyToFuture: true }, week, later, activityTypes, phases[0], TODAY);
    expect(writes.map((w) => w.patch.date)).toEqual(['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25', '2027-01-01']);
  });
});

describe('changeCheck', () => {
  it('matches the canvas when Thursday becomes an easy run', () => {
    const d = chooseWhat(draftFrom(tempo), whatOptions(tempo, activityTypes)[0], tempo, activityTypes);
    expect(changeCheck(tempo, d, ctx)).toEqual([
      { kind: 'ok', text: 'No third hard day in a row' },
      { kind: 'ok', text: 'Hard sessions within the cap of 3' },
      { kind: 'ok', text: 'Run time unchanged' },
      { kind: 'note', text: "Run intervals already covered by Barry's" },
    ]);
  });
  it('notes time lost and a busy day when moving or swapping', () => {
    const moved = changeCheck(tempo, { ...draftFrom(tempo), date: '2026-12-05' }, ctx);
    expect(moved).toContainEqual({ kind: 'note', text: 'Saturday already has Technique swim' });
    const barrys = whatOptions(tempo, activityTypes).find((o) => o.label === "Barry's")!;
    const swapped = changeCheck(tempo, chooseWhat(draftFrom(tempo), barrys, tempo, activityTypes), ctx);
    expect(swapped).toContainEqual({ kind: 'note', text: 'Run time down 23 min' });
    expect(swapped).toContainEqual({ kind: 'note', text: 'Strength time up 25 min' });
  });
  it('counts the day a session leaves as rest, so a move onto the rest day keeps one', () => {
    expect(changeCheck(tempo, { ...draftFrom(tempo), date: '2026-12-04' }, ctx)).not.toContainEqual({
      kind: 'note',
      text: 'No rest day left this week',
    });
  });
  it('flags losing the rest day', () => {
    const swim = on('2026-12-05');
    expect(changeCheck(swim, { ...draftFrom(swim), date: '2026-12-04' }, ctx)).not.toContainEqual({
      kind: 'note',
      text: 'No rest day left this week',
    });
    const rest = on('2026-12-04');
    const run = whatOptions(rest, activityTypes).find((o) => o.label === 'Easy run')!;
    expect(changeCheck(rest, chooseWhat(draftFrom(rest), run, rest, activityTypes), ctx)).toContainEqual({
      kind: 'note',
      text: 'No rest day left this week',
    });
  });
});

describe('moveDays', () => {
  it('offers the rest of the week, not past days or its own', () => {
    expect(moveDays(tempo, MONDAY, TODAY)).toEqual(['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-05', '2026-12-06']);
  });
});
