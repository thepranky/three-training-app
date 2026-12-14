import type { ActivityType, SessionSteps } from '../data/types';

// Load is one number from duration × intensity (brief). Effort is out of 10, so an hour
// flat out is 60 and an hour at effort 5 is 30. supabase/seed.sql uses the same formula.

/** Effort assumed for a class, which has no steps: hard classes 8, others 5. */
export const CLASS_EFFORT = { hard: 8, other: 5 } as const;

export function stepsLoad(steps: SessionSteps): number {
  return steps.blocks.reduce((sum, b) => sum + (b.durationMin * b.effort) / 10, 0);
}

/** Length of one class: the minutes it credits across all buckets. */
export function classMinutes(activity: ActivityType): number {
  return Object.values(activity.creditMinutes ?? {}).reduce((sum, m) => sum + (m ?? 0), 0);
}

export function classLoad(activity: ActivityType): number {
  return (classMinutes(activity) * (activity.isHard ? CLASS_EFFORT.hard : CLASS_EFFORT.other)) / 10;
}
