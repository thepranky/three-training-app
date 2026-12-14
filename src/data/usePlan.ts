import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { dataSource } from './backend';
import { readCache, writeCache } from './cache';
import { onDataChanged } from './events';
import { loadPreferencesFile, type PreferencesFile } from './preferences';
import type { PlanSnapshot, SessionWithActivity, WorkoutWithOptions } from './source';
import { toIsoDate } from '../lib/dates';
import type { PredictorSettings } from '../lib/predictor';
import type { ClaudeChange, IsoDate, LogEntry, Prediction } from './types';

export interface PlanState {
  data: PlanSnapshot | null;
  /** loading: first load; ready: fresh from the source; offline: showing the cached copy; error: nothing to show. */
  status: 'loading' | 'ready' | 'offline' | 'error';
  error?: string;
  /** When the cached copy was saved, while offline. */
  savedAt?: string;
  sample: boolean;
  refresh: () => void;
}

/**
 * Loads the plan for a date range each time the screen comes into focus.
 * With `cacheKey`, the last good result is kept on the device and shown when the load fails.
 */
export function usePlan(from: IsoDate, to: IsoDate, cacheKey?: string): PlanState {
  const [state, setState] = useState<Omit<PlanState, 'refresh' | 'sample'>>(() => {
    const cached = cacheKey ? readCache(cacheKey) : null;
    // Show the cached copy straight away while the fresh load runs.
    return { data: cached?.snapshot ?? null, status: 'loading', savedAt: cached?.savedAt };
  });
  const latest = useRef(0);

  const load = useCallback(() => {
    const request = ++latest.current;
    dataSource.loadRange(from, to).then(
      (data) => {
        if (request !== latest.current) return;
        if (cacheKey) writeCache(cacheKey, data);
        setState({ data, status: 'ready', savedAt: undefined });
      },
      (e: unknown) => {
        if (request !== latest.current) return;
        const error = e instanceof Error ? e.message : String(e);
        setState((prev) => {
          // Keep showing what we have (the cache, or an earlier load) and say it's not fresh.
          if (prev.data && prev.data.from <= from && prev.data.to >= to) {
            return { ...prev, status: 'offline', error, savedAt: prev.savedAt ?? new Date().toISOString() };
          }
          return { data: null, status: 'error', error };
        });
      },
    );
  }, [from, to, cacheKey]);

  useFocusEffect(load);
  // Reload when an Apple Health sync or an edit elsewhere changes the data.
  useEffect(() => onDataChanged(load), [load]);

  // A different range (e.g. the next week) shouldn't show the previous range's data.
  const data = state.data && state.data.from <= from && state.data.to >= to ? state.data : null;
  const status = data ? state.status : state.status === 'error' || state.status === 'offline' ? 'error' : 'loading';
  return { ...state, data, status, sample: dataSource.kind === 'sample', refresh: load };
}

type ItemStatus = 'loading' | 'ready' | 'missing' | 'error';

/** Loads one item each time the screen comes into focus, and after data changes. */
function useItem<T>(
  id: string,
  loader: (id: string) => Promise<T | null>,
): { data: T | null; status: ItemStatus; error?: string; refresh: () => void } {
  const [state, setState] = useState<{ data: T | null; status: ItemStatus; error?: string }>({
    data: null,
    status: 'loading',
  });
  const latest = useRef(0);
  const load = useCallback(() => {
    const request = ++latest.current;
    loader(id).then(
      (data) => request === latest.current && setState({ data, status: data ? 'ready' : 'missing' }),
      (e: unknown) =>
        request === latest.current &&
        setState({ data: null, status: 'error', error: e instanceof Error ? e.message : String(e) }),
    );
  }, [id, loader]);
  useFocusEffect(load);
  useEffect(() => onDataChanged(load), [load]);
  return { ...state, refresh: load };
}

const loadSession = (id: string) => dataSource.loadSession(id);
const loadWorkout = (id: string) => dataSource.loadWorkout(id);

export function useSession(id: string) {
  return useItem<SessionWithActivity>(id, loadSession);
}

export function useWorkout(id: string) {
  return useItem<WorkoutWithOptions>(id, loadWorkout);
}

const loadPredictions = () => dataSource.loadPredictions();
const loadPredictorSettings = () => dataSource.loadPredictorSettings();

/** Every saved estimate, newest first; empty until the first loads. */
export function usePredictions(): Prediction[] {
  return useItem<Prediction[]>('predictions', loadPredictions).data ?? [];
}

export function usePredictorSettings() {
  return useItem<PredictorSettings>('settings', loadPredictorSettings);
}

/** Logs are asked for by workout and session ids, carried in one key: "w:a,b|s:c". */
const loadLogsByKey = (key: string) => {
  const [w = '', s = ''] = key.split('|').map((part) => part.slice(2));
  return dataSource.loadLogs(w ? w.split(',') : [], s ? s.split(',') : []);
};

/** Ratings and skip notes for these workouts and sessions. */
export function useLogs(workoutIds: string[], sessionIds: string[]): LogEntry[] {
  return useItem<LogEntry[]>(`w:${workoutIds.join(',')}|s:${sessionIds.join(',')}`, loadLogsByKey).data ?? [];
}

const loadClaudeChanges = () => dataSource.loadClaudeChanges();

/** What Claude changed through the connector in the last two weeks, newest first. */
export function useClaudeChanges() {
  return useItem<ClaudeChange[]>('claude-changes', loadClaudeChanges);
}

const loadFile = () => loadPreferencesFile(dataSource, toIsoDate(new Date()));

/** My training preferences, with what I've changed in the plan lately. */
export function usePreferencesFile() {
  return useItem<PreferencesFile>('preferences', loadFile);
}
