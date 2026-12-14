// Today works offline from the last data it loaded (brief: "the Today screen works from
// cached data when there is no signal"). Stored in expo-sqlite's localStorage.
import 'expo-sqlite/localStorage/install';
import type { PlanSnapshot } from './source';

// Bump when PlanSnapshot changes shape, so an old copy isn't read as the new one.
const VERSION = 2;

interface Saved {
  version: number;
  savedAt: string;
  snapshot: PlanSnapshot;
}

export function readCache(key: string): { snapshot: PlanSnapshot; savedAt: string } | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Saved;
    return saved.version === VERSION ? { snapshot: saved.snapshot, savedAt: saved.savedAt } : null;
  } catch {
    return null;
  }
}

export function writeCache(key: string, snapshot: PlanSnapshot, now = new Date()): void {
  try {
    const saved: Saved = { version: VERSION, savedAt: now.toISOString(), snapshot };
    localStorage.setItem(key, JSON.stringify(saved));
  } catch {
    // A full or missing store only costs the offline copy.
  }
}

export function clearCache(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}
