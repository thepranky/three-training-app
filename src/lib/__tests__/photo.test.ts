import { describe, expect, it } from '@jest/globals';
import { activityTypes, sampleSessions } from '../../data/sample';
import { PHOTOS_PER_SUBJECT, photoNumber, photoSubject } from '../photo';

const TODAY = '2026-12-03';
const [planned] = sampleSessions('2026-12-03', '2026-12-03', TODAY);
const only = (activityTypeId: string, over = {}) => [{ ...planned, date: TODAY, activityTypeId, ...over }];

describe('photoSubject', () => {
  it('follows today’s sport', () => {
    expect(photoSubject(TODAY, only('swim'), activityTypes)).toBe('swim');
    expect(photoSubject(TODAY, only('bike'), activityTypes)).toBe('bike');
    expect(photoSubject(TODAY, only('run'), activityTypes)).toBe('run');
    expect(photoSubject(TODAY, only('gym'), activityTypes)).toBe('strength');
  });
  it('shows a class by its sport, or strength when it mixes sports', () => {
    expect(photoSubject(TODAY, only('spin'), activityTypes)).toBe('bike');
    expect(photoSubject(TODAY, only('hyrox'), activityTypes)).toBe('strength');
  });
  it('rests on a rest day and on a day with nothing planned', () => {
    expect(photoSubject(TODAY, only('rest', { sessionType: 'rest' }), activityTypes)).toBe('rest');
    expect(photoSubject(TODAY, [], activityTypes)).toBe('rest');
  });
  it('follows the session shown first when there are two', () => {
    const two = [...only('run', { id: 'a', isAnchor: false }), ...only('bike', { id: 'b', isAnchor: true })];
    expect(photoSubject(TODAY, two, activityTypes)).toBe('bike');
  });
});

describe('photoNumber', () => {
  it('goes to the next photo each time the app is opened, then round again', () => {
    expect([0, 1, 2, 3, 4].map(photoNumber)).toEqual([0, 1, 2, 0, 1]);
    expect(PHOTOS_PER_SUBJECT).toBe(3);
  });
  it('starts at the first photo when the saved count is missing or wrong', () => {
    expect(photoNumber(NaN)).toBe(0);
    expect(photoNumber(-2)).toBe(0);
  });
});
