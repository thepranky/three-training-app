// Saving changes made in the sheets. Every session change goes through the data source,
// which the backend records in session_change, so the original plan is kept.
import type { ChangeWrite } from '../lib/change';
import { dataSource } from './backend';
import { notifyDataChanged } from './events';
import type { ActivityTypePatch, NewSession } from './source';
import type { IsoDate, Session } from './types';

export async function saveChange(writes: ChangeWrite[]): Promise<void> {
  try {
    for (const w of writes) await dataSource.updateSession(w.sessionId, w.patch);
  } finally {
    // Show whatever was saved, even if a later write failed.
    notifyDataChanged();
  }
}

export async function addSession(input: NewSession): Promise<string> {
  const id = await dataSource.createSession(input);
  notifyDataChanged();
  return id;
}

export async function saveCredit(activityTypeId: string, patch: ActivityTypePatch): Promise<void> {
  await dataSource.updateActivityType(activityTypeId, patch);
  notifyDataChanged();
}

/** Sessions after this week, to the end of the phase: for "apply to future" changes. */
export async function loadLater(from: IsoDate, to: IsoDate): Promise<Session[]> {
  if (to < from) return [];
  return (await dataSource.loadRange(from, to)).sessions;
}
