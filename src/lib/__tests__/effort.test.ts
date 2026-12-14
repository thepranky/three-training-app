import { describe, expect, it, test } from '@jest/globals';
import { effortAt, effortWord, effortX } from '../effort';

describe('the effort slider', () => {
  const track = { width: 328, inset: 14 };
  it('has ten even stops between its ends', () => {
    expect([14, 47, 48, 164, 314].map((x) => effortAt(x, track))).toEqual([1, 2, 2, 6, 10]);
  });
  it('stays within 1 and 10 when dragged past the ends', () => {
    expect([effortAt(-50, track), effortAt(900, track)]).toEqual([1, 10]);
  });
  test.each([1, 4, 7, 10])('puts the handle for %s where a tap there gives it back', (n) => {
    expect(effortAt(effortX(n, track), track)).toBe(n);
  });
  it('puts every effort into words', () => {
    expect([1, 3, 5, 7, 9, 10].map(effortWord)).toEqual(['Very easy', 'Easy', 'Steady', 'Hard', 'Very hard', 'All out']);
  });
});
