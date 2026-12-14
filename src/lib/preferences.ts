// The one file that says how I like to train: settings the block builder follows, notes for
// Claude, and what I've changed in practice. Claude updates it through the connector.
import type { ActivityType, IsoDate, Session, SportBucket } from '../data/types';
import { mondayOf, weekdayLong } from './dates';
import { sessionMinutes } from './plan';

/** The sessions a week is made of. The short run goes wherever the long ride goes. */
export const SLOTS = ['strength_1', 'strength_2', 'swim_1', 'swim_2', 'weekday_run', 'weekday_ride', 'long_ride', 'long_run'] as const;
export type Slot = (typeof SLOTS)[number];

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface PreferenceNote {
  text: string;
  by: 'me' | 'claude';
  on: IsoDate;
}

export interface Preferences {
  /** Days that differ from the season's usual week. */
  days: Partial<Record<Slot, Weekday>>;
  /** Longest session Monday to Friday. */
  weekdayMaxMin: number;
  /** Plan one hard session a week. */
  hardSession: boolean;
  /** Percent of the season table's minutes, per sport. */
  lengths: Partial<Record<SportBucket, number>>;
  notes: PreferenceNote[];
}

export const DEFAULT_PREFERENCES: Preferences = { days: {}, weekdayMaxMin: 50, hardSession: true, lengths: {}, notes: [] };

const SPORTS: SportBucket[] = ['swim', 'bike', 'run', 'strength'];
const LENGTH_RANGE = [50, 120] as const;
const WEEKDAY_MAX_RANGE = [20, 120] as const;
const within = (v: unknown, [lo, hi]: readonly [number, number]): v is number => typeof v === 'number' && v >= lo && v <= hi;

/** The saved file as the app uses it. Anything missing or unknown falls back to the season's own. */
export function toPreferences(body: unknown): Preferences {
  const b = (body ?? {}) as Record<string, unknown>;
  const entries = (v: unknown) => Object.entries((v ?? {}) as Record<string, unknown>);
  return {
    days: Object.fromEntries(
      entries(b.days).filter(([slot, day]) => SLOTS.includes(slot as Slot) && WEEKDAYS.includes(day as Weekday)),
    ) as Preferences['days'],
    weekdayMaxMin: within(b.weekdayMaxMin, WEEKDAY_MAX_RANGE) ? b.weekdayMaxMin : DEFAULT_PREFERENCES.weekdayMaxMin,
    hardSession: typeof b.hardSession === 'boolean' ? b.hardSession : DEFAULT_PREFERENCES.hardSession,
    lengths: Object.fromEntries(
      entries(b.lengths).filter(([sport, pct]) => SPORTS.includes(sport as SportBucket) && within(pct, LENGTH_RANGE)),
    ) as Preferences['lengths'],
    notes: Array.isArray(b.notes) ? (b.notes as PreferenceNote[]).filter((n) => typeof n?.text === 'string') : [],
  };
}

// ---------------------------------------------------------------- changing

export interface PreferencesUpdate {
  /** Null puts a session back on its usual day. */
  days?: Partial<Record<Slot, Weekday | null>>;
  weekdayMaxMin?: number;
  hardSession?: boolean;
  /** Null puts a sport back to the season table. */
  lengths?: Partial<Record<SportBucket, number | null>>;
  addNote?: string;
  /** The note's exact words. */
  removeNote?: string;
}

const SLOT_NAME: Record<Slot, string> = {
  strength_1: 'first strength', strength_2: 'second strength', swim_1: 'first swim', swim_2: 'second swim',
  weekday_run: 'weekday run', weekday_ride: 'weekday ride', long_ride: 'long ride', long_run: 'long run',
};
const SPORT_PLURAL: Record<SportBucket, string> = { swim: 'swims', bike: 'rides', run: 'runs', strength: 'strength' };

function merge<K extends string, V>(now: Partial<Record<K, V>>, change: Partial<Record<K, V | null>> | undefined): Partial<Record<K, V>> {
  return Object.fromEntries(Object.entries({ ...now, ...change }).filter(([, v]) => v !== null && v !== undefined)) as Partial<Record<K, V>>;
}

/** The file after a change, and how that change reads in the list of Claude's changes. */
export function updatePreferences(
  now: Preferences,
  change: PreferencesUpdate,
  by: PreferenceNote['by'],
  today: IsoDate,
): { preferences: Preferences; summary: string } {
  const said: string[] = [];
  for (const [slot, day] of Object.entries(change.days ?? {})) said.push(`${SLOT_NAME[slot as Slot]} on ${day ?? 'its usual day'}`);
  if (change.weekdayMaxMin !== undefined) said.push(`weekday sessions up to ${change.weekdayMaxMin} min`);
  if (change.hardSession !== undefined) said.push(change.hardSession ? 'one planned hard session a week' : 'no planned hard session');
  for (const [sport, pct] of Object.entries(change.lengths ?? {})) said.push(`${SPORT_PLURAL[sport as SportBucket]} at ${pct === null ? 'their usual length' : `${pct}%`}`);
  let notes = now.notes;
  if (change.removeNote !== undefined) {
    if (!notes.some((n) => n.text === change.removeNote)) throw new Error(`There’s no note “${change.removeNote}”.`);
    notes = notes.filter((n) => n.text !== change.removeNote);
    said.push(`removed the note “${change.removeNote}”`);
  }
  if (change.addNote) {
    notes = [...notes, { text: change.addNote, by, on: today }];
    said.push(`noted “${change.addNote}”`);
  }
  if (!said.length) throw new Error('Nothing to change.');
  return {
    preferences: {
      days: merge(now.days, change.days),
      weekdayMaxMin: change.weekdayMaxMin ?? now.weekdayMaxMin,
      hardSession: change.hardSession ?? now.hardSession,
      lengths: merge(now.lengths, change.lengths),
      notes,
    },
    summary: `Preferences: ${said.join(', ')}`,
  };
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The settings the builder follows, for the app. Days and lengths only where they differ from the season. */
export function settingLines(p: Preferences): { label: string; value: string }[] {
  return [
    { label: 'Weekday sessions', value: `Up to ${p.weekdayMaxMin} min` },
    { label: 'Hard sessions', value: p.hardSession ? '1 a week' : 'None planned' },
    ...SLOTS.filter((s) => p.days[s]).map((s) => ({ label: capital(SLOT_NAME[s]), value: p.days[s] as string })),
    ...SPORTS.filter((s) => p.lengths[s]).map((s) => ({ label: `${capital(s)} length`, value: `${p.lengths[s]}%` })),
  ];
}

// ---------------------------------------------------------------- learning from my changes

export interface LearnedChange {
  /** "Moved Thursday’s strength to Friday" */
  text: string;
  times: number;
  /** The day it was last planned for. */
  last: IsoDate;
}

/** "Thursday’s strength", "Sunday’s long run", "Tuesday’s intervals run". */
function nameOf(s: Session, activity: ActivityType | undefined): string {
  const day = `${weekdayLong(s.date)}’s`;
  const sport = activity?.creditMinutes ? null : activity?.sportBucket;
  if (!sport) return `${day} ${s.title}`;
  if (sport === 'strength') return `${day} strength`;
  const noun = { swim: 'swim', bike: 'ride', run: 'run' }[sport];
  return `${day} ${['long', 'intervals', 'tempo'].includes(s.sessionType) ? `${s.sessionType} ` : ''}${noun}`;
}

/** Minutes a session has to change by to count as shorter or longer. */
const LENGTH_CHANGE_MIN = 5;

function changesTo(o: Session, now: Session | undefined, types: Record<string, ActivityType>, today: IsoDate): string[] {
  const name = nameOf(o, types[o.activityTypeId]);
  if (!now) return [`Removed ${name}`];
  if (now.status === 'skipped') return [`Skipped ${name}`];
  const out: string[] = [];
  if (now.date !== o.date) out.push(`Moved ${name} to ${mondayOf(now.date) === mondayOf(o.date) ? weekdayLong(now.date) : 'another week'}`);
  if (now.activityTypeId !== o.activityTypeId) out.push(`Swapped ${name} for ${now.title}`);
  else if (now.sessionType !== o.sessionType) {
    const type = now.sessionType;
    if (type === 'easy' || type === 'long') out.push(`Made ${name} ${type}`);
    else out.push(`Changed ${name} to ${type === 'test' ? 'a test' : type}`);
  } else {
    const change = sessionMinutes(now, types[now.activityTypeId]) - sessionMinutes(o, types[o.activityTypeId]);
    if (Math.abs(change) >= LENGTH_CHANGE_MIN) out.push(`Made ${name} ${change < 0 ? 'shorter' : 'longer'}`);
  }
  if (now.status !== 'done' && now.date < today) out.push(`Missed ${name}`);
  return out;
}

/**
 * What I've done differently from the plan as first made, most repeated first. Worked out from
 * the sessions themselves, so undoing a change takes it out again.
 */
export function learnedChanges(
  original: Session[],
  now: Session[],
  types: Record<string, ActivityType>,
  today: IsoDate,
): LearnedChange[] {
  const current = new Map(now.map((s) => [s.id, s]));
  const found = new Map<string, LearnedChange>();
  for (const o of original.filter((s) => s.sessionType !== 'rest')) {
    for (const text of changesTo(o, current.get(o.id), types, today)) {
      const before = found.get(text);
      found.set(text, { text, times: (before?.times ?? 0) + 1, last: before && before.last > o.date ? before.last : o.date });
    }
  }
  return [...found.values()].sort((a, b) => b.times - a.times || b.last.localeCompare(a.last));
}
