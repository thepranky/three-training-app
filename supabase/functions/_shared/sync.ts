// Fetches recovery, sleep and cycles from WHOOP and writes them to `recovery`.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { env } from './server.ts';
import {
  WHOOP_API,
  WHOOP_TOKEN_URL,
  needsRefresh,
  recoveryRows,
  whoopUserId,
  type WhoopCycle,
  type WhoopRecovery,
  type WhoopSleep,
} from './whoop.ts';

export interface Connection {
  user_id: string;
  whoop_user_id: number | null;
  access_token: string;
  refresh_token: string;
  expires_at: string;
  last_sync_at: string | null;
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
}

/** Posts a form to WHOOP's token endpoint (standard OAuth 2.0). */
export async function tokenRequest(fields: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(WHOOP_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...fields, client_id: env('WHOOP_CLIENT_ID'), client_secret: env('WHOOP_CLIENT_SECRET') }),
  });
  if (!res.ok) throw new Error(`WHOOP token request failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as TokenResponse;
}

export function expiresAt(t: TokenResponse, now = new Date()): string {
  return new Date(now.getTime() + t.expires_in * 1000).toISOString();
}

/**
 * A valid access token. WHOOP rotates the refresh token on each use and only the first use
 * succeeds, so the new pair is saved straight away; if another sync got there first, its
 * tokens are used instead.
 */
async function accessToken(db: SupabaseClient, conn: Connection, now: Date): Promise<string> {
  if (!needsRefresh(conn.expires_at, now)) return conn.access_token;
  try {
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: conn.refresh_token, scope: 'offline' });
    const { error } = await db
      .from('whoop_connection')
      .update({ access_token: t.access_token, refresh_token: t.refresh_token ?? conn.refresh_token, expires_at: expiresAt(t, now) })
      .eq('user_id', conn.user_id);
    if (error) throw new Error(error.message);
    return t.access_token;
  } catch (e) {
    const { data } = await db.from('whoop_connection').select('access_token, refresh_token, expires_at').eq('user_id', conn.user_id).single();
    if (data && data.refresh_token !== conn.refresh_token && !needsRefresh(data.expires_at, now)) return data.access_token;
    throw e;
  }
}

/** Every page of a v2 collection from `start`. */
async function collection<T>(path: string, token: string, start: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = null;
  do {
    const q = new URLSearchParams({ limit: '25', start, ...(next ? { nextToken: next } : {}) });
    const res = await fetch(`${WHOOP_API}${path}?${q}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) throw new Error('WHOOP refused the connection. Connect WHOOP again.');
    if (!res.ok) throw new Error(`WHOOP ${path} failed (${res.status})`);
    const page = (await res.json()) as { records: T[]; next_token?: string | null };
    out.push(...page.records);
    next = page.next_token || null;
  } while (next);
  return out;
}

/** What a sync saved, and how many records WHOOP sent, to tell "nothing there" from "nothing kept". */
export interface SyncResult {
  days: number;
  received: { recoveries: number; sleeps: number; naps: number; cycles: number; from: string };
}

/**
 * Until a first day is saved, a sync reads 30 days, so nights the band uploads late are still
 * found. After that it goes back 3 days before the last one, as WHOOP rescores.
 */
const FIRST_DAYS = 30;
const OVERLAP_DAYS = 3;

export async function syncConnection(db: SupabaseClient, conn: Connection, now = new Date()): Promise<SyncResult> {
  try {
    const token = await accessToken(db, conn, now);
    const { data: saved, error: savedError } = await db.from('recovery').select('date').eq('user_id', conn.user_id).limit(1);
    if (savedError) throw new Error(savedError.message);
    const since = saved.length ? conn.last_sync_at : null;
    const from = new Date(since ?? now);
    from.setUTCDate(from.getUTCDate() - (since ? OVERLAP_DAYS : FIRST_DAYS));
    const start = from.toISOString();
    // Cycles and sleeps from a day earlier, so the first night's cycle is there too.
    const before = new Date(from.getTime() - 86_400_000).toISOString();
    const [recoveries, sleeps, cycles] = await Promise.all([
      collection<WhoopRecovery>('/v2/recovery', token, start),
      collection<WhoopSleep>('/v2/activity/sleep', token, before),
      collection<WhoopCycle>('/v2/cycle', token, before),
    ]);
    const rows = recoveryRows(recoveries, sleeps, cycles).filter((r) => r.date >= start.slice(0, 10));
    if (rows.length) {
      const { error } = await db
        .from('recovery')
        .upsert(rows.map((r) => ({ ...r, user_id: conn.user_id })), { onConflict: 'user_id,date' });
      if (error) throw new Error(error.message);
    }
    const memberId = conn.whoop_user_id ?? whoopUserId([...sleeps, ...cycles, ...recoveries]);
    await db
      .from('whoop_connection')
      .update({ last_sync_at: now.toISOString(), last_error: null, whoop_user_id: memberId })
      .eq('user_id', conn.user_id);
    const naps = sleeps.filter((x) => x.nap).length;
    return {
      days: rows.length,
      received: { recoveries: recoveries.length, sleeps: sleeps.length - naps, naps, cycles: cycles.length, from: start },
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db.from('whoop_connection').update({ last_error: message }).eq('user_id', conn.user_id);
    throw e;
  }
}

export const CONNECTION_COLUMNS = 'user_id, whoop_user_id, access_token, refresh_token, expires_at, last_sync_at';
