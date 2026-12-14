// The effort slider's arithmetic (brief, Log: "RPE, 1 to 10"): ten even stops along a track.

/** The track's width, and how far in from each end its first and last stops are. */
export interface Track {
  width: number;
  inset: number;
}

export function effortAt(x: number, { width, inset }: Track): number {
  const along = (x - inset) / Math.max(1, width - 2 * inset);
  return Math.max(1, Math.min(10, Math.round(along * 9) + 1));
}

/** Where the handle's centre sits for an effort. */
export function effortX(effort: number, { width, inset }: Track): number {
  return inset + ((effort - 1) / 9) * (width - 2 * inset);
}

const WORDS = ['Very easy', 'Very easy', 'Easy', 'Easy', 'Steady', 'Steady', 'Hard', 'Hard', 'Very hard', 'All out'];

export function effortWord(effort: number): string {
  return WORDS[effort - 1] ?? '';
}
