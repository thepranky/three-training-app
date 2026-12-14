// My training preferences file as one thing: the saved settings and notes, with what I've
// changed in the plan lately worked out beside them. The app and the Claude connector both read it here.
import { addDays } from '../lib/dates';
import { learnedChanges, type LearnedChange, type Preferences } from '../lib/preferences';
import type { DataSource } from './source';
import type { IsoDate } from './types';

export interface PreferencesFile {
  preferences: Preferences;
  learned: LearnedChange[];
}

const LOOK_BACK_DAYS = 56;
const LOOK_AHEAD_DAYS = 28;
/** A session moved to another week is still found, rather than read as removed. */
const MARGIN_DAYS = 35;

export async function loadPreferencesFile(source: DataSource, today: IsoDate): Promise<PreferencesFile> {
  const from = addDays(today, -LOOK_BACK_DAYS);
  const to = addDays(today, LOOK_AHEAD_DAYS);
  const [preferences, snap] = await Promise.all([
    source.loadPreferences(),
    source.loadRange(addDays(from, -MARGIN_DAYS), addDays(to, MARGIN_DAYS)),
  ]);
  const original = snap.original.filter((s) => s.date >= from && s.date <= to);
  return { preferences, learned: learnedChanges(original, snap.sessions, snap.activityTypes, today) };
}
