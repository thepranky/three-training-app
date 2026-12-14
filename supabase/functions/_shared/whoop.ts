// WHOOP's v2 API (https://developer.whoop.com/api) and how its records become rows of the
// `recovery` table. Plain code with no imports, so the edge functions (Deno) and the app's
// tests (Jest) share it.

export const WHOOP_AUTH_URL = 'https://api.prod.whoop.com/oauth/oauth2/auth';
export const WHOOP_TOKEN_URL = 'https://api.prod.whoop.com/oauth/oauth2/token';
export const WHOOP_API = 'https://api.prod.whoop.com/developer';
/** `offline` is what gets a refresh token. */
export const WHOOP_SCOPES = ['offline', 'read:recovery', 'read:sleep', 'read:cycles'];

export interface WhoopRecovery {
  cycle_id: number;
  sleep_id: string;
  user_id: number;
  score_state: string;
  score?: { recovery_score: number; resting_heart_rate: number; hrv_rmssd_milli: number } | null;
}

export interface WhoopSleep {
  id: string;
  cycle_id: number;
  user_id: number;
  start: string;
  end: string;
  /** e.g. "-05:00" */
  timezone_offset: string;
  nap: boolean;
  score_state: string;
  score?: {
    stage_summary: {
      total_light_sleep_time_milli: number;
      total_slow_wave_sleep_time_milli: number;
      total_rem_sleep_time_milli: number;
    };
  } | null;
}

export interface WhoopCycle {
  id: number;
  user_id: number;
  start: string;
  end?: string | null;
  timezone_offset: string;
  score_state: string;
  score?: { strain: number } | null;
}

export interface RecoveryRow {
  date: string;
  recovery_pct: number | null;
  hrv_ms: number | null;
  resting_hr: number | null;
  sleep_min: number | null;
  strain: number | null;
}

/** The calendar day of a moment where it happened: "2026-12-02T06:30:00Z" at "+01:00" → "2026-12-02". */
export function localDate(iso: string, offset: string): string {
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(offset || '+00:00');
  const minutes = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString().slice(0, 10);
}

/** Time asleep: light, deep and REM, without time awake in bed. */
export function sleepMinutes(sleep: WhoopSleep): number | null {
  const s = sleep.score?.stage_summary;
  if (sleep.score_state !== 'SCORED' || !s) return null;
  return Math.round(
    (s.total_light_sleep_time_milli + s.total_slow_wave_sleep_time_milli + s.total_rem_sleep_time_milli) / 60_000,
  );
}

/**
 * One row per day, for the day you wake up, as the WHOOP app shows it: the night's main
 * sleep (naps left out), its recovery, and the strain of the cycle that sleep starts.
 * A day with two main sleeps keeps the longer.
 */
export function recoveryRows(recoveries: WhoopRecovery[], sleeps: WhoopSleep[], cycles: WhoopCycle[]): RecoveryRow[] {
  const recoveryBySleep = new Map(recoveries.map((r) => [r.sleep_id, r]));
  const cycleById = new Map(cycles.map((c) => [c.id, c]));
  const byDate = new Map<string, { row: RecoveryRow; asleep: number }>();
  for (const sleep of sleeps) {
    if (sleep.nap) continue;
    const date = localDate(sleep.end, sleep.timezone_offset);
    const asleep = sleepMinutes(sleep);
    const rec = recoveryBySleep.get(sleep.id);
    const score = rec?.score_state === 'SCORED' ? rec.score : null;
    const cycle = cycleById.get(sleep.cycle_id);
    const strain = cycle?.score_state === 'SCORED' && cycle.score ? Math.round(cycle.score.strain * 10) / 10 : null;
    const row: RecoveryRow = {
      date,
      recovery_pct: score ? Math.round(score.recovery_score) : null,
      hrv_ms: score ? Math.round(score.hrv_rmssd_milli * 10) / 10 : null,
      resting_hr: score ? Math.round(score.resting_heart_rate) : null,
      sleep_min: asleep,
      strain,
    };
    const existing = byDate.get(date);
    if (!existing || (asleep ?? 0) > existing.asleep) byDate.set(date, { row, asleep: asleep ?? 0 });
  }
  return [...byDate.values()].map((v) => v.row).sort((a, b) => a.date.localeCompare(b.date));
}

/** The WHOOP member id behind some records, to route webhooks. */
export function whoopUserId(records: { user_id: number }[]): number | null {
  return records[0]?.user_id ?? null;
}

/** Refresh a little before the token runs out. */
export function needsRefresh(expiresAt: string, now: Date): boolean {
  return new Date(expiresAt).getTime() - now.getTime() < 5 * 60_000;
}

/** The authorise link the app opens. */
export function authorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: WHOOP_SCOPES.join(' '),
    state,
  });
  return `${WHOOP_AUTH_URL}?${q.toString()}`;
}

/** Where the callback may send the browser back to: the app, or the web build on this machine. */
export function allowedReturn(url: string): boolean {
  return /^three:\/\//.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
}

/**
 * WHOOP signs each webhook: base64(HMAC-SHA256(timestamp header + raw body, client secret)).
 * Compared in constant time.
 */
export async function validSignature(rawBody: string, timestamp: string, signature: string, secret: string): Promise<boolean> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(timestamp + rawBody)));
  let binary = '';
  for (const b of mac) binary += String.fromCharCode(b);
  const expected = btoa(binary);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
