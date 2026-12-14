// WHOOP from the app's side: is it connected, connect it, and bring recovery up to date.
// The tokens and WHOOP's API calls stay in the edge functions (supabase/functions/whoop-*).
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { supabase } from './backend';
import { notifyDataChanged } from './events';

export interface WhoopStatus {
  /** False on sample data, where there's no backend to connect to. */
  available: boolean;
  connected: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
}

export async function whoopStatus(): Promise<WhoopStatus> {
  if (!supabase) return { available: false, connected: false, lastSyncAt: null, lastError: null };
  const { data, error } = await supabase.rpc('whoop_status');
  if (error) throw new Error(error.message);
  const row = (data as { connected: boolean; last_sync_at: string | null; last_error: string | null }[])[0];
  return { available: true, connected: !!row?.connected, lastSyncAt: row?.last_sync_at ?? null, lastError: row?.last_error ?? null };
}

/** The error a function returned, in its own words where it gave some. */
async function functionError(error: unknown): Promise<Error> {
  const context = (error as { context?: Response }).context;
  if (context && typeof context.json === 'function') {
    const body = (await context.json().catch(() => null)) as { error?: string } | null;
    if (body?.error) return new Error(body.error);
  }
  return error instanceof Error ? error : new Error(String(error));
}

export type ConnectResult = { kind: 'connected'; days: number } | { kind: 'cancelled' } | { kind: 'error'; message: string };

/**
 * Opens WHOOP's sign-in. WHOOP sends the browser to the whoop-callback function, which saves
 * the connection, runs the first sync and sends it back here (three://, or the app's address
 * on the web), closing the sign-in sheet.
 */
export async function connectWhoop(): Promise<ConnectResult> {
  if (!supabase) return { kind: 'error', message: 'WHOOP needs the backend; the app is on sample data.' };
  // On the web createURL drops the final slash, which whoop-connect insists on.
  const returnTo = Linking.createURL('/').replace(/\/?$/, '/');
  const { data, error } = await supabase.functions.invoke<{ url: string }>('whoop-connect', { body: { returnTo } });
  if (error || !data) return { kind: 'error', message: (await functionError(error)).message };
  let result: WebBrowser.WebBrowserAuthSessionResult;
  try {
    result = await WebBrowser.openAuthSessionAsync(data.url, returnTo);
  } catch (e) {
    // On the web the sign-in is a popup, which a browser may block.
    const blocked = e instanceof Error && /blocked|failed to open/i.test(e.message);
    return { kind: 'error', message: blocked ? 'The WHOOP window was blocked. Allow pop-ups for this page and try again.' : String(e) };
  }
  if (result.type !== 'success') return { kind: 'cancelled' };
  notifyDataChanged();
  return readResult(result.url);
}

/** What the callback put on the return link: ?whoop=connected&days=… or ?whoop=error&reason=… */
export function readResult(url: string): ConnectResult {
  const params = new URL(url).searchParams;
  if (params.get('whoop') === 'connected') return { kind: 'connected', days: Number(params.get('days') ?? 0) };
  const reason = params.get('reason');
  return {
    kind: 'error',
    message:
      reason === 'access_denied' || reason === 'denied'
        ? 'WHOOP access wasn’t allowed.'
        : reason === 'expired'
          ? 'The sign-in took too long. Try again.'
          : 'WHOOP didn’t accept the sign-in. Try again.',
  };
}

let running: Promise<void> | null = null;

/** Brings recovery up to date when WHOOP is connected. Quiet when it isn't. */
export function syncWhoop(): Promise<void> {
  running ??= (async () => {
    try {
      if (!supabase) return;
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) return;
      const { data, error } = await supabase.functions.invoke<{ connected: boolean; days: number }>('whoop-sync', { body: {} });
      if (error) throw await functionError(error);
      if (data?.connected) notifyDataChanged();
    } finally {
      running = null;
    }
  })();
  return running;
}
