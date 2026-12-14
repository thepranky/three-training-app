// Where WHOOP sends the browser after sign-in (the redirect URL in WHOOP's dashboard).
// Swaps the code for tokens, saves them, runs the first sync and goes back to the app.
import { admin, env } from '../_shared/server.ts';
import { CONNECTION_COLUMNS, expiresAt, syncConnection, tokenRequest, type Connection } from '../_shared/sync.ts';

function back(returnTo: string, result: Record<string, string>): Response {
  const url = new URL(returnTo);
  for (const [k, v] of Object.entries(result)) url.searchParams.set(k, v);
  return new Response(null, { status: 302, headers: { Location: url.toString() } });
}

// Plain text: Supabase serves HTML from a function as text, tags and all.
function page(message: string, status = 400): Response {
  return new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

Deno.serve(async (req) => {
  const params = new URL(req.url).searchParams;
  const state = params.get('state');
  if (!state) return page('This link is missing its state. Start again from the app.');

  const db = admin();
  const { data: saved } = await db.from('whoop_oauth_state').delete().eq('state', state).select('user_id, return_to, created_at').maybeSingle();
  if (!saved) return page('This sign-in link has expired or was already used. Start again from the app.');
  if (Date.now() - new Date(saved.created_at).getTime() > 15 * 60_000) return back(saved.return_to, { whoop: 'error', reason: 'expired' });

  const code = params.get('code');
  if (!code) return back(saved.return_to, { whoop: 'error', reason: params.get('error') ?? 'denied' });

  try {
    const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: env('WHOOP_REDIRECT_URI') });
    if (!t.refresh_token) throw new Error('WHOOP gave no refresh token; the offline scope may be missing.');
    const { data, error } = await db
      .from('whoop_connection')
      .upsert(
        {
          user_id: saved.user_id,
          access_token: t.access_token,
          refresh_token: t.refresh_token,
          expires_at: expiresAt(t),
          scope: t.scope ?? '',
          connected_at: new Date().toISOString(),
          last_sync_at: null,
          last_error: null,
        },
        { onConflict: 'user_id' },
      )
      .select(CONNECTION_COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    const { days } = await syncConnection(db, data as Connection);
    return back(saved.return_to, { whoop: 'connected', days: String(days) });
  } catch (e) {
    console.error('WHOOP connect failed', e);
    return back(saved.return_to, { whoop: 'error', reason: 'token' });
  }
});
