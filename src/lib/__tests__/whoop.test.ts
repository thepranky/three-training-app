/**
 * @jest-environment node
 */
// The WHOOP mapping shared with the edge functions (supabase/functions/_shared/whoop.ts).
import { describe, expect, it } from '@jest/globals';
import {
  allowedReturn,
  authorizeUrl,
  localDate,
  needsRefresh,
  recoveryRows,
  validSignature,
  type WhoopCycle,
  type WhoopRecovery,
  type WhoopSleep,
} from '../../../supabase/functions/_shared/whoop';

// Shapes from WHOOP's v2 API reference.
const sleep = (id: string, cycle: number, start: string, end: string, extra: Partial<WhoopSleep> = {}): WhoopSleep => ({
  id,
  cycle_id: cycle,
  user_id: 10129,
  start,
  end,
  timezone_offset: '+00:00',
  nap: false,
  score_state: 'SCORED',
  score: {
    stage_summary: {
      total_light_sleep_time_milli: 14905851,
      total_slow_wave_sleep_time_milli: 6630370,
      total_rem_sleep_time_milli: 5879573,
    },
  },
  ...extra,
});
const recovery = (sleepId: string, cycle: number, score: number): WhoopRecovery => ({
  cycle_id: cycle,
  sleep_id: sleepId,
  user_id: 10129,
  score_state: 'SCORED',
  score: { recovery_score: score, resting_heart_rate: 52, hrv_rmssd_milli: 68.4321 },
});
const cycle = (id: number, strain: number): WhoopCycle => ({
  id,
  user_id: 10129,
  start: '2026-12-01T22:40:00.000Z',
  timezone_offset: '+00:00',
  score_state: 'SCORED',
  score: { strain },
});

describe('localDate', () => {
  it('dates a moment where it happened', () => {
    expect(localDate('2026-12-02T06:30:00.000Z', '+00:00')).toBe('2026-12-02');
    expect(localDate('2026-12-02T23:30:00.000Z', '+01:00')).toBe('2026-12-03');
    expect(localDate('2026-12-02T03:00:00.000Z', '-05:00')).toBe('2026-12-01');
  });
});

describe('recoveryRows', () => {
  it('makes one row for the day you wake up, with sleep, recovery and strain', () => {
    const rows = recoveryRows(
      [recovery('s1', 1, 64)],
      [sleep('s1', 1, '2026-12-01T22:40:00.000Z', '2026-12-02T06:45:00.000Z')],
      [cycle(1, 11.2951)],
    );
    // Light + deep + REM: 27,415,794 ms, 457 min.
    expect(rows).toEqual([{ date: '2026-12-02', recovery_pct: 64, hrv_ms: 68.4, resting_hr: 52, sleep_min: 457, strain: 11.3 }]);
  });

  it('leaves naps out, keeps the longer of two nights, and leaves unscored values empty', () => {
    const short = sleep('s2', 2, '2026-12-02T01:00:00.000Z', '2026-12-02T03:00:00.000Z', {
      score: { stage_summary: { total_light_sleep_time_milli: 3_600_000, total_slow_wave_sleep_time_milli: 0, total_rem_sleep_time_milli: 0 } },
    });
    const rows = recoveryRows(
      [{ ...recovery('s1', 1, 64), score_state: 'PENDING_SCORE', score: null }],
      [
        sleep('s1', 1, '2026-12-01T22:40:00.000Z', '2026-12-02T06:45:00.000Z'),
        short,
        sleep('nap', 1, '2026-12-02T13:00:00.000Z', '2026-12-02T13:30:00.000Z', { nap: true }),
      ],
      [{ ...cycle(1, 9), score_state: 'PENDING_SCORE', score: null }],
    );
    expect(rows).toEqual([{ date: '2026-12-02', recovery_pct: null, hrv_ms: null, resting_hr: null, sleep_min: 457, strain: null }]);
  });
});

describe('tokens and links', () => {
  it('refreshes within five minutes of expiry', () => {
    const now = new Date('2026-12-02T10:00:00Z');
    expect(needsRefresh('2026-12-02T10:04:00Z', now)).toBe(true);
    expect(needsRefresh('2026-12-02T10:30:00Z', now)).toBe(false);
  });
  it('asks for offline access and the three read scopes', () => {
    const url = new URL(authorizeUrl('id', 'https://x.supabase.co/functions/v1/whoop-callback', 'abcdefgh12345678'));
    expect(url.searchParams.get('scope')).toBe('offline read:recovery read:sleep read:cycles');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('state')).toBe('abcdefgh12345678');
  });
  it('sends the browser back only to the app or the local web build', () => {
    expect(allowedReturn('three:///')).toBe(true);
    expect(allowedReturn('http://localhost:8081/')).toBe(true);
    expect(allowedReturn('https://evil.example/')).toBe(false);
    expect(allowedReturn('http://localhost.evil.example/')).toBe(false);
  });
});

describe('webhook signature', () => {
  const secret = 'client-secret';
  const body = '{"user_id":456,"id":"550e8400-e29b-41d4-a716-446655440000","type":"recovery.updated","trace_id":"t"}';
  const timestamp = '1764666000000';
  // Worked out separately: base64(HMAC-SHA256(timestamp + body, secret)).
  const signature = '4M1ysSCWvaJyR1p6dAyyXsO8IaBi+xnXi3Ci1O4rP2k=';

  it('accepts WHOOP’s signature and rejects anything changed', async () => {
    expect(await validSignature(body, timestamp, signature, secret)).toBe(true);
    expect(await validSignature(body + ' ', timestamp, signature, secret)).toBe(false);
    expect(await validSignature(body, '1764666000001', signature, secret)).toBe(false);
    expect(await validSignature(body, timestamp, signature, 'other')).toBe(false);
  });
});
