import { describe, expect, it } from '@jest/globals';
import { activityTypes } from '../../data/sample';
import type { Session } from '../../data/types';
import { stepsFor } from '../change';
import { DEFAULT_PREFERENCES, learnedChanges, settingLines, toPreferences, updatePreferences } from '../preferences';

const TODAY = '2027-01-25';
const make = (id: string, date: string, activityTypeId: string, sessionType: Session['sessionType'], minutes = 30): Session => ({
  id, date, activityTypeId, sessionType, title: id, purpose: '', load: 0, isAnchor: false, status: 'planned', source: 'generated',
  steps: sessionType === 'rest' ? null : stepsFor((activityTypes[activityTypeId].sportBucket ?? 'run'), sessionType, minutes),
});
// Thursdays and a Tuesday in January 2027.
const gym1 = make('gym1', '2027-01-07', 'gym', 'strength', 45);
const gym2 = make('gym2', '2027-01-14', 'gym', 'strength', 45);
const run = make('run', '2027-01-12', 'run', 'intervals');
const longRun = make('long', '2027-01-17', 'run', 'long');
const learn = (original: Session[], now: Session[]) => learnedChanges(original, now, activityTypes, TODAY).map((c) => [c.text, c.times]);
const done = (s: Session, patch: Partial<Session> = {}): Session => ({ ...s, status: 'done', ...patch });

describe('what I’ve changed', () => {
  it('counts the same move once for each time', () => {
    expect(learn([gym1, gym2], [done(gym1, { date: '2027-01-08' }), done(gym2, { date: '2027-01-15' })])).toEqual([
      ['Moved Thursday’s strength to Friday', 2],
    ]);
  });
  it('notices swaps, easing, lengths, skips, misses and removals', () => {
    expect(learn([gym1], [done(gym1, { activityTypeId: 'hyrox', sessionType: 'class', title: 'Hyrox class', steps: null })])).toEqual([
      ['Swapped Thursday’s strength for Hyrox class', 1],
    ]);
    expect(learn([run], [done(run, { sessionType: 'easy', steps: stepsFor('run', 'easy', 30) })])).toEqual([['Made Tuesday’s intervals run easy', 1]]);
    expect(learn([run], [done(run, { sessionType: 'tempo' })])).toEqual([['Changed Tuesday’s intervals run to tempo', 1]]);
    expect(learn([run], [done(run, { sessionType: 'test' })])).toEqual([['Changed Tuesday’s intervals run to a test', 1]]);
    expect(learn([run], [done(run, { steps: stepsFor('run', 'intervals', 20) })])).toEqual([['Made Tuesday’s intervals run shorter', 1]]);
    expect(learn([longRun], [done(longRun, { steps: stepsFor('run', 'long', 45) })])).toEqual([['Made Sunday’s long run longer', 1]]);
    expect(learn([gym1], [{ ...gym1, status: 'skipped' }])).toEqual([['Skipped Thursday’s strength', 1]]);
    expect(learn([gym1], [gym1])).toEqual([['Missed Thursday’s strength', 1]]);
    expect(learn([gym1], [])).toEqual([['Removed Thursday’s strength', 1]]);
  });
  it('ignores sessions done as planned, rest days and what’s still to come', () => {
    const rest = make('rest', '2027-01-08', 'rest', 'rest');
    const later = make('later', '2027-01-28', 'gym', 'strength');
    expect(learn([gym1, rest, later], [done(gym1), later])).toEqual([]);
  });
  it('puts the most repeated first', () => {
    const changes = learn([run, gym1, gym2], [{ ...run, status: 'skipped' }, { ...gym1, status: 'skipped' }, { ...gym2, status: 'skipped' }]);
    expect(changes).toEqual([['Skipped Thursday’s strength', 2], ['Skipped Tuesday’s intervals run', 1]]);
  });
});

describe('the saved file', () => {
  it('fills in what’s missing and drops what it doesn’t know', () => {
    expect(toPreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(toPreferences({ weekdayMaxMin: 40, days: { swim_1: 'Friday', nap: 'Monday', swim_2: 'Someday' }, lengths: { run: 500 } })).toEqual({
      ...DEFAULT_PREFERENCES, weekdayMaxMin: 40, days: { swim_1: 'Friday' },
    });
  });
  it('changes only what’s given, and says so', () => {
    const first = updatePreferences(DEFAULT_PREFERENCES, { days: { swim_1: 'Friday' }, weekdayMaxMin: 45, addNote: 'No running after Hyrox' }, 'claude', TODAY);
    expect(first.preferences).toEqual({
      ...DEFAULT_PREFERENCES, days: { swim_1: 'Friday' }, weekdayMaxMin: 45,
      notes: [{ text: 'No running after Hyrox', by: 'claude', on: TODAY }],
    });
    expect(first.summary).toBe('Preferences: first swim on Friday, weekday sessions up to 45 min, noted “No running after Hyrox”');
    const second = updatePreferences(first.preferences, { days: { swim_1: null }, lengths: { run: 90 }, hardSession: false, removeNote: 'No running after Hyrox' }, 'claude', TODAY);
    expect(second.preferences).toEqual({ ...DEFAULT_PREFERENCES, weekdayMaxMin: 45, hardSession: false, lengths: { run: 90 } });
    expect(second.summary).toBe('Preferences: first swim on its usual day, no planned hard session, runs at 90%, removed the note “No running after Hyrox”');
  });
  it('refuses a note that isn’t there, and an empty change', () => {
    expect(() => updatePreferences(DEFAULT_PREFERENCES, { removeNote: 'x' }, 'claude', TODAY)).toThrow('There’s no note “x”.');
    expect(() => updatePreferences(DEFAULT_PREFERENCES, {}, 'claude', TODAY)).toThrow('Nothing to change.');
  });
  it('reads as settings', () => {
    expect(settingLines({ ...DEFAULT_PREFERENCES, days: { long_ride: 'Sunday' }, lengths: { swim: 110 } })).toEqual([
      { label: 'Weekday sessions', value: 'Up to 50 min' },
      { label: 'Hard sessions', value: '1 a week' },
      { label: 'Long ride', value: 'Sunday' },
      { label: 'Swim length', value: '110%' },
    ]);
  });
});
