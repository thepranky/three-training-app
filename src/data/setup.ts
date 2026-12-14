// Whether this user has been through setup on this phone. Setup is the "Connect your data"
// step for now; the race, classes and starting-point steps arrive with their build steps.
import 'expo-sqlite/localStorage/install';
import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();

function key(userId: string) {
  return `setup:${userId}`;
}

function setupDone(userId: string): boolean {
  try {
    return localStorage.getItem(key(userId)) === 'done';
  } catch {
    return true;
  }
}

export function finishSetup(userId: string): void {
  try {
    localStorage.setItem(key(userId), 'done');
  } catch {
    // Setup shows again next launch; nothing is lost.
  }
  for (const l of listeners) l();
}

/** True when a signed-in user hasn't finished setup yet. */
export function useNeedsSetup(userId: string | null): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => !!userId && !setupDone(userId),
  );
}
