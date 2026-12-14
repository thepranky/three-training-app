// The background photo all screens share. It changes when the app is left, not when it comes
// back, so the new one is already there on return and never swaps in view.
import 'expo-sqlite/localStorage/install';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { photoNumber, type PhotoSubject } from '../lib/photo';

const KEY = 'photo-opens';

function savedOpens(): number {
  try {
    return Number(localStorage.getItem(KEY) ?? 0);
  } catch {
    return 0;
  }
}

let opens = savedOpens();
let subject: PhotoSubject | null = null;

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

AppState.addEventListener('change', (state) => {
  // Only really leaving: a permission prompt or Control Centre makes the app 'inactive'.
  if (state !== 'background') return;
  opens = (Number.isFinite(opens) ? opens : 0) + 1;
  try {
    localStorage.setItem(KEY, String(opens));
  } catch {
    // The next launch may repeat a photo.
  }
  changed();
});

/** Today says what the photo is of; the other screens follow it. */
export function useTodaysPhoto(next: PhotoSubject | null): void {
  useEffect(() => {
    if (!next || next === subject) return;
    subject = next;
    changed();
  }, [next]);
}

export function usePhoto(): { subject: PhotoSubject | null; number: number } {
  return {
    subject: useSyncExternalStore(subscribe, () => subject),
    number: useSyncExternalStore(subscribe, () => photoNumber(opens)),
  };
}
