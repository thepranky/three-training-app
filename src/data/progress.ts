// Keeps the saved estimates and goal bests up to date (brief: "Recalculate after every key
// session or test, and keep each estimate so the Progress screen can chart it over time").
// Runs after each Apple Health sync, a workout added by hand, and a change of predictor inputs.
import { addDays, toIsoDate } from '../lib/dates';
import { WINDOW_DAYS, changedEnough, legOf, predict, testResults, type PredictorResult, type PredictorSettings } from '../lib/predictor';
import { goalBest } from '../lib/progress';
import { goalDates, goalMonth } from '../lib/season';
import { dataSource } from './backend';
import { notifyDataChanged } from './events';
import type { LogEntry } from './types';
import type { NewWorkout } from './source';

let running: Promise<PredictorResult | null> | null = null;

/** Recalculates the prediction and this month's goal bests, saving what changed. One at a time. */
export function refreshProgress(now = new Date()): Promise<PredictorResult | null> {
  running ??= (async () => {
    try {
      const today = toIsoDate(now);
      const month = goalMonth(today);
      const goalDays = goalDates(month);
      const from = addDays(today, -WINDOW_DAYS) < goalDays.from ? addDays(today, -WINDOW_DAYS) : goalDays.from;
      const [snap, predictions, settings] = await Promise.all([
        dataSource.loadRange(from, goalDays.to),
        dataSource.loadPredictions(),
        dataSource.loadPredictorSettings(),
      ]);
      if (!snap.race) return null;
      const tests = testResults(snap.sessions, snap.workouts, legOf(snap.activityTypes));
      const done = snap.workouts.filter((w) => w.date <= today);
      const result = predict(snap.race, done, tests, settings, today);
      let changed = false;
      if (result.prediction && changedEnough(predictions[0], result.prediction)) {
        await dataSource.savePrediction(result.prediction);
        changed = true;
      }
      for (const goal of snap.goals.filter((g) => g.month === month)) {
        const best = goalBest(goal, done, tests);
        if (best !== null && best !== goal.currentBest) {
          await dataSource.updateGoalBest(goal.id, best);
          changed = true;
        }
      }
      if (changed) notifyDataChanged();
      return result;
    } finally {
      running = null;
    }
  })();
  return running;
}

export async function savePredictorSettings(settings: PredictorSettings): Promise<void> {
  await dataSource.savePredictorSettings(settings);
  await refreshProgress();
  notifyDataChanged();
}

export async function saveLog(entry: LogEntry): Promise<void> {
  await dataSource.saveLog(entry);
  notifyDataChanged();
}

/** Adds a workout by hand (Log, "Add manually") and rates it in one go. */
export async function addManualWorkout(input: NewWorkout, effort: number | null, note: string): Promise<string> {
  const id = await dataSource.addWorkout(input);
  if (effort !== null || note) await dataSource.saveLog({ workoutId: id, sessionId: null, effort, note });
  await refreshProgress();
  notifyDataChanged();
  return id;
}
