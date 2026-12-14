import { useEffect } from 'react';
import { AppState } from 'react-native';
import { refreshProgress } from './progress';
import { syncHealth } from './sync';
import { syncWhoop } from './whoop';

/**
 * Imports new Apple Health workouts when the app opens and each time it comes back to the front,
 * then brings the predicted finish and goal bests up to date. Recovery comes from WHOOP at the
 * same moments; the backend also syncs it hourly and on WHOOP's webhooks.
 */
export function useHealthSync(): void {
  useEffect(() => {
    const run = () =>
      syncHealth()
        .catch((e: unknown) => {
          // A failed sync keeps its anchor and is retried next time; the screens show what's stored.
          console.warn('Apple Health sync failed', e);
        })
        .then(() => refreshProgress())
        .catch((e: unknown) => console.warn('Updating the prediction failed', e));
    const whoop = () => syncWhoop().catch((e: unknown) => console.warn('WHOOP sync failed', e));
    whoop();
    run();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        run();
        whoop();
      }
    });
    return () => sub.remove();
  }, []);
}
