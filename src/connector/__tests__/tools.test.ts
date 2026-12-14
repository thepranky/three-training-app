import { describe, expect, it } from '@jest/globals';
import { sampleSource } from '../../data/source';
import type { SessionPatch } from '../../lib/rules';
import {
  deleteSession,
  getPlan,
  getPrediction,
  getRecentTraining,
  getRecovery,
  londonToday,
  moveSession,
  setMonthlyGoal,
  updateTrainingPreferences,
  upsertSession,
  type ConnectorStore,
  type Context,
} from '../tools';

// Wednesday. The sample week: SWM, BRY, SPN, RUN tempo, REST, SWM, BKE. Each test uses its own week,
// since the sample data remembers changes.
const TODAY = '2026-12-02';
const source = sampleSource(() => new Date(2026, 11, 2, 9));

/** Stands in for the database functions: saves to the sample data and keeps the summaries. */
function context(): Context & { log: string[]; saved: { id: string | null; values: Record<string, unknown> }[] } {
  const log: string[] = [];
  const saved: { id: string | null; values: Record<string, unknown> }[] = [];
  const names: Record<string, string> = { activity_type_id: 'activityTypeId', session_type: 'sessionType', is_anchor: 'isAnchor' };
  const store: ConnectorStore = {
    async saveSession(id, values, summary) {
      log.push(summary);
      saved.push({ id, values });
      const patch = Object.fromEntries(Object.entries(values).map(([k, v]) => [names[k] ?? k, v])) as SessionPatch;
      if (id) {
        await source.updateSession(id, patch);
        return { id };
      }
      return { id: await source.createSession({ isAnchor: false, source: 'claude', ...patch } as never) };
    },
    async deleteSession(_id, summary) {
      log.push(summary);
    },
    async saveGoal(id, values, summary) {
      log.push(summary);
      saved.push({ id, values });
      return { id: id ?? 'new-goal' };
    },
    async savePreferences(body, summary) {
      log.push(summary);
      saved.push({ id: null, values: body as never });
    },
  };
  return { source, store, today: TODAY, log, saved };
}

describe('preferences', () => {
  it('come with the plan, with the season', async () => {
    const plan = await getPlan(context(), { from: '2026-12-02', to: '2026-12-06' });
    expect(plan.season).toHaveLength(8);
    expect(plan.season[1]).toEqual({
      name: 'February', start: '2027-02-01', end: '2027-02-28', phase: 'Base', biggest_week: '5 h 10',
      focus: 'Second swim, short run straight after the ride',
    });
    expect(plan.training_preferences).toMatchObject({ weekday_max_minutes: 50, planned_hard_session: true, days: {}, length_percent: {}, notes: [] });
  });
  it('come with the goal that counts on those days', async () => {
    const goal = (id: string, month: string) => ({ id, month, kind: 'count' as const, sport: 'swim' as const, description: id, target: 1, currentBest: null });
    const ctx = context();
    const withGoals: typeof ctx.source = {
      ...ctx.source,
      loadRange: async (from, to) => ({ ...(await ctx.source.loadRange(from, to)), goals: [goal('May', '2027-05-01'), goal('June', '2027-06-01')] }),
    };
    const plan = await getPlan({ ...ctx, source: withGoals }, { from: '2027-05-24', to: '2027-05-30' });
    expect(plan.monthly_goals.map((g) => g.id)).toEqual(['June']);
  });
  it('are saved whole, with a summary to undo by', async () => {
    const ctx = context();
    const r = await updateTrainingPreferences(ctx, { days: { swim_1: 'Friday' }, weekday_max_minutes: 45, add_note: 'Hyrox at weekends' });
    expect(ctx.log).toEqual(['Preferences: first swim on Friday, weekday sessions up to 45 min, noted “Hyrox at weekends”']);
    expect(ctx.saved[0].values).toEqual({
      days: { swim_1: 'Friday' }, weekdayMaxMin: 45, hardSession: true, lengths: {},
      notes: [{ text: 'Hyrox at weekends', by: 'claude', on: TODAY }],
    });
    expect(r.applies_to).toMatch(/months filled in from now on/);
  });
  it('explain what can’t be changed', async () => {
    await expect(updateTrainingPreferences(context(), {})).rejects.toThrow('Nothing to change.');
  });
});

describe('reading', () => {
  it('gives the plan for a range: race, phase, goals, weeks and sessions', async () => {
    const plan = await getPlan(context(), { from: '2026-12-02', to: '2026-12-06' });
    expect(plan.race).toMatchObject({ name: 'London T100', days_to_go: 263 });
    expect(plan.sessions.map((s) => [s.date, s.activity])).toEqual([
      ['2026-12-02', 'SPN'],
      ['2026-12-03', 'RUN'],
      ['2026-12-04', 'REST'],
      ['2026-12-05', 'SWM'],
      ['2026-12-06', 'BKE'],
    ]);
    expect(plan.weeks).toHaveLength(1);
    expect(plan.weeks[0]).toMatchObject({ monday: '2026-11-30', phase: 'Pre-season', hard_sessions: { done: 1, total: 3, cap: 3 } });
    expect(plan.weeks[0].to_fix[0]).toMatch(/Make Thursday an easy run\?/);
    expect(plan.monthly_goals[0]).toMatchObject({ sport: 'swim', target: 1500 });
    expect(plan.activities.find((a) => a.code === 'BRY')).toMatchObject({ hard: true, class_counts_as_minutes: { run: 25, strength: 25 } });
  });

  it('gives training, recovery and the prediction', async () => {
    const training = await getRecentTraining(context(), { from: '2026-11-30', to: TODAY });
    expect(training.workouts.map((w) => w.title)).toEqual(['Technique swim', "Barry's"]);
    expect(training.workouts[0]).toMatchObject({ minutes: 47, effort_out_of_10: 4 });
    expect((await getRecovery(context(), { from: '2026-12-01', to: TODAY })).days).toHaveLength(2);
    expect((await getPrediction(context())).prediction?.finish).toMatch(/^3:\d\d$/);
  });

  it('refuses dates it can’t use', async () => {
    await expect(getPlan(context(), { from: '2026-12-06', to: '2026-12-01' })).rejects.toThrow('before');
    await expect(getPlan(context(), { from: '2026-02-30', to: '2026-03-01' })).rejects.toThrow('isn’t a date');
    await expect(getPlan(context(), { from: '2026-01-01', to: '2026-12-31' })).rejects.toThrow('or fewer');
  });

  it('knows today in London', () => {
    expect(londonToday(new Date('2027-06-30T23:30:00Z'))).toBe('2027-07-01');
    expect(londonToday(new Date('2026-12-02T23:30:00Z'))).toBe('2026-12-02');
  });
});

describe('changing a session', () => {
  it('moves it, says so, and describes the week', async () => {
    const ctx = context();
    const r = await moveSession(ctx, { id: 'sample-2026-12-10', date: '2026-12-11' });
    expect(ctx.log).toEqual(['Moved Tempo run from Thu 10 Dec to Fri 11 Dec']);
    expect(ctx.saved[0].values).toEqual({ date: '2026-12-11' });
    expect(r.session).toMatchObject({ date: '2026-12-11', title: 'Tempo run' });
    expect(r.weeks[0].monday).toBe('2026-12-07');
  });

  it('describes both weeks when it moves to another one', async () => {
    const r = await moveSession(context(), { id: 'sample-2026-12-31', date: '2027-01-05' });
    expect(r.weeks.map((w) => w.monday)).toEqual(['2026-12-28', '2027-01-04']);
    expect(r.this_change).toEqual([]);
    expect(r.same_day).toEqual(['Easy run']);
  });

  it('makes a tempo run easy by the app’s own rules', async () => {
    const ctx = context();
    const r = await upsertSession(ctx, { id: 'sample-2026-12-17', session_type: 'easy' });
    expect(ctx.log).toEqual(['Changed Tempo run on Thu 17 Dec to Easy run']);
    expect(r.session).toMatchObject({ title: 'Easy run', type: 'easy', minutes: 48, hard: false, load: 17.2 });
    expect(r.this_change).toContain('No third hard day in a row');
  });

  it('sets a length, or exact steps with a fresh label', async () => {
    const ctx = context();
    const long = await upsertSession(ctx, { id: 'sample-2026-12-20', minutes: 100 });
    expect(long.session).toMatchObject({ minutes: 100, type: 'endurance' });
    const steps = [
      { part: 'warmup' as const, minutes: 10, effort: 3 },
      { part: 'main' as const, minutes: 6, effort: 8 },
      { part: 'main' as const, minutes: 2, effort: 3 },
      { part: 'main' as const, minutes: 6, effort: 8 },
      { part: 'cooldown' as const, minutes: 10, effort: 3 },
    ];
    const own = await upsertSession(ctx, { id: 'sample-2026-12-24', steps });
    expect(own.session?.steps?.summary).toBe('2 × 6 min tempo');
    expect(ctx.log).toEqual(['Made 100 min (was 75): Endurance ride on Sun 20 Dec', 'Made 34 min (was 48): Tempo run on Thu 24 Dec']);
    await expect(upsertSession(ctx, { id: 'sample-2026-12-24', minutes: 40 })).rejects.toThrow('3 × 8 min, 2 × 12 min, 5 × 5 min');
  });

  it('skips a session and plans it again', async () => {
    const ctx = context();
    expect((await upsertSession(ctx, { id: 'sample-2026-12-26', status: 'skipped' })).weeks[0].to_fix.join(' ')).toMatch(/You skipped Saturday’s Technique swim/);
    await upsertSession(ctx, { id: 'sample-2026-12-26', status: 'planned' });
    expect(ctx.log).toEqual(['Skipped Technique swim on Sat 26 Dec', 'Planned Technique swim on Sat 26 Dec again']);
  });

  it('adds a class by name or code, credited by its profile', async () => {
    const ctx = context();
    const r = await upsertSession(ctx, { date: '2027-01-15', activity: 'hyrox class' });
    expect(ctx.log).toEqual(['Added Hyrox class on Fri 15 Jan']);
    expect(ctx.saved[0]).toMatchObject({ id: null, values: { date: '2027-01-15', session_type: 'class', title: 'Hyrox class', status: 'planned', load: 48 } });
    expect(r.session).toMatchObject({ added_by: 'claude', hard: true, minutes: 60 });
  });

  it('speaks up for swimming and the long ride', async () => {
    const swim = await upsertSession(context(), { id: 'sample-2027-01-20', activity: 'BRY' });
    expect(swim.this_change[0]).toMatch(/Nothing replaces swimming/);
    const ride = await upsertSession(context(), { id: 'sample-2027-01-23', activity: 'SPN' });
    expect(ride.this_change[0]).toMatch(/Spin doesn’t replace the long outdoor ride/);
  });

  it('refuses what the rules don’t allow, saying why', async () => {
    const ctx = context();
    await expect(moveSession(ctx, { id: 'sample-2026-12-01', date: '2026-12-04' })).rejects.toThrow('already done');
    await expect(moveSession(ctx, { id: 'sample-2027-01-28', date: '2026-12-01' })).rejects.toThrow('has passed');
    await expect(moveSession(ctx, { id: 'nope', date: '2026-12-04' })).rejects.toThrow('no session with that id');
    await expect(moveSession(ctx, { id: 'sample-2027-01-28', date: '2027-01-28' })).rejects.toThrow('Nothing changed');
    await expect(upsertSession(ctx, { date: '2027-01-29', activity: 'yoga' })).rejects.toThrow('SWM, BKE, RUN');
    await expect(upsertSession(ctx, { date: '2027-01-29', activity: 'RUN', session_type: 'technique' })).rejects.toThrow('easy, tempo, intervals, long, test');
    await expect(upsertSession(ctx, { date: '2027-01-29', activity: 'BRY', minutes: 40 })).rejects.toThrow('credit profile');
    await expect(upsertSession(ctx, { activity: 'RUN' })).rejects.toThrow('needs a date');
    expect(ctx.log).toEqual([]);
  });

  it('removes a session with a warning when it was a key one', async () => {
    const ctx = context();
    const r = await deleteSession(ctx, { id: 'sample-2027-01-31' });
    expect(ctx.log).toEqual(['Removed Long run on Sun 31 Jan']);
    expect(r.this_change).toEqual(['That was a key session, one the week is built around.']);
  });
});

describe('monthly goals', () => {
  it('adds one, or changes the month’s goal of that kind', async () => {
    const ctx = context();
    await setMonthlyGoal(ctx, { month: '2027-01', kind: 'distance', sport: 'run', description: '10 km run', target: 10000 });
    await setMonthlyGoal(ctx, { month: '2026-12', kind: 'distance', sport: 'swim', description: '1,800 m non-stop swim', target: 1800 });
    expect(ctx.saved.map((s) => s.id)).toEqual([null, 'sample-goal']);
    expect(ctx.log[0]).toBe('Added a goal for January 2027: 10 km run (10 km)');
    expect(ctx.log[1]).toBe('Changed December 2026’s goal “1,500 m non-stop swim” to 1,800 m non-stop swim (1,800 m)');
    await expect(setMonthlyGoal(ctx, { month: '2026-11', kind: 'count', sport: 'run', description: 'x', target: 4 })).rejects.toThrow('passed');
  });
});
