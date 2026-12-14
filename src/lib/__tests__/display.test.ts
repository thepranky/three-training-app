import { describe, expect, it, test } from '@jest/globals';
import { type } from '../../theme';
import { linePoints } from '../chart';

describe('big text', () => {
  // iOS cuts off whatever is taller than the line. Inter's tallest letters and its descent
  // together need one font size; a little more keeps the edges clear.
  test.each(Object.entries(type))('%s has room for its letters', (_, style) => {
    expect((style.lineHeight as number) / (style.fontSize as number)).toBeGreaterThanOrEqual(1.05);
  });
});

describe('the recovery line', () => {
  const inside = { width: 300, height: 64, pad: 6 };
  it('keeps the dot inside the chart at 0 and 100', () => {
    const [low, high] = linePoints([0, 100], inside);
    expect(low).toEqual({ x: 6, y: 58 });
    expect(high).toEqual({ x: 294, y: 6 });
  });
  it('puts a single reading at the right', () => {
    expect(linePoints([50], inside)).toEqual([{ x: 294, y: 32 }]);
  });
});
