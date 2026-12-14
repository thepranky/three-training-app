import type { SessionSteps, Step } from '../data/types';

export type Intensity = 'easy' | 'steady' | 'hard';

/** Effort out of 10 to the workout shape's three fill strengths. */
export function intensityOf(effort: number): Intensity {
  if (effort >= 8) return 'hard';
  if (effort >= 5) return 'steady';
  return 'easy';
}

/** Height of a block as a share of the shape's height (matches the Today design: 16, 32, 50 of 52 px). */
export const intensityHeight: Record<Intensity, number> = {
  easy: 0.31,
  steady: 0.62,
  hard: 0.96,
};

export interface ShapeBlock {
  durationMin: number;
  intensity: Intensity;
}

export function shapeBlocks(steps: SessionSteps): ShapeBlock[] {
  return steps.blocks
    .filter((b) => b.durationMin > 0)
    .map((b) => ({ durationMin: b.durationMin, intensity: intensityOf(b.effort) }));
}

function minutes(blocks: Step[]): number {
  return blocks.reduce((sum, b) => sum + b.durationMin, 0);
}

/** Words for the shape's accessibility label, e.g. "10 minute warm-up, 3 × 8 min tempo, 10 minute cool-down". */
export function shapeDescription(steps: SessionSteps): string {
  const warm = minutes(steps.blocks.filter((b) => b.part === 'warmup'));
  const cool = minutes(steps.blocks.filter((b) => b.part === 'cooldown'));
  const parts: string[] = [];
  if (warm > 0) parts.push(`${warm} minute warm-up`);
  parts.push(steps.mainLabel);
  if (cool > 0) parts.push(`${cool} minute cool-down`);
  return `Workout: ${parts.join(', ')}`;
}

export function totalMinutes(steps: SessionSteps): number {
  return minutes(steps.blocks);
}
