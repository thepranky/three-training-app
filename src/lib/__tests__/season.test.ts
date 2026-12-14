import { describe, expect, it, test } from '@jest/globals';
import { addDays, mondayOf } from '../dates';
import { SEASON, blockOfWeek, goalMonth, hardCapFor, peakHoursText, weekOfBlock } from '../season';

describe('the season', () => {
  it('runs end to end from 1 January to race day', () => {
    expect(SEASON[0].start).toBe('2027-01-01');
    expect(SEASON.at(-1)!.end).toBe('2027-08-22');
    SEASON.slice(1).forEach((b, i) => {
      expect(b.start).toBe(addDays(SEASON[i].end, 1));
      expect(mondayOf(b.start)).toBe(b.start);
    });
  });
  it('puts a week in the block its Sunday is in', () => {
    expect(blockOfWeek('2026-12-28')?.key).toBe('january');
    expect(blockOfWeek('2026-12-21')).toBeUndefined();
    expect(weekOfBlock(SEASON[0], '2026-12-28')).toBe(0);
    expect(weekOfBlock(SEASON[0], '2027-01-04')).toBe(1);
    expect(weekOfBlock(SEASON[1], '2027-02-22')).toBe(4);
  });
  test.each([
    ['2026-12-14', null], ['2027-01-04', 1], ['2027-02-01', 1], ['2027-03-01', 2], ['2027-03-29', 1], ['2027-04-26', 1],
    ['2027-05-24', 2], ['2027-06-21', 2], ['2027-07-19', 2], ['2027-08-02', 2], ['2027-08-09', 1], ['2027-08-16', 1],
  ])('hard cap in the week of %s is %s', (monday, cap) => {
    expect(hardCapFor(monday)).toBe(cap);
  });
  it('keeps goals with the block, not the calendar month', () => {
    expect(goalMonth('2027-05-24')).toBe('2027-06-01');
    expect(goalMonth('2027-03-29')).toBe('2027-04-01');
    expect(goalMonth('2026-12-20')).toBe('2026-12-01');
  });
  it('says how long the biggest week is', () => {
    expect(SEASON.map(peakHoursText)).toEqual(['4 h 20', '5 h 10', '5 h 50', 'Under 1 h', '5 h 30', '6 h', '7 h', '7 h']);
  });
});
