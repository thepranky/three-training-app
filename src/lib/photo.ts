// Which background photo to show: its subject follows today's session, and each time the app is
// opened it moves on to the next of that subject's photos.
import type { ActivityType, IsoDate, Session, SportBucket } from '../data/types';
import { trainingOn } from './plan';

export type PhotoSubject = SportBucket | 'rest';

export const PHOTOS_PER_SUBJECT = 3;

export function photoSubject(today: IsoDate, sessions: Session[], activityTypes: Record<string, ActivityType>): PhotoSubject {
  const session = trainingOn(today, sessions)[0];
  if (!session) return 'rest';
  // Classes that mix sports (Barry's, Hyrox) are run and strength.
  return activityTypes[session.activityTypeId]?.sportBucket ?? 'strength';
}

/** The photo, from 0, for the number of times the app has been opened before. */
export function photoNumber(opens: number): number {
  return opens > 0 ? Math.floor(opens) % PHOTOS_PER_SUBJECT : 0;
}
