// Starts connecting WHOOP: saves a state for the signed-in user and returns WHOOP's sign-in link.
import { admin, callerId, cors, env, json, randomState } from '../_shared/server.ts';
import { allowedReturn, authorizeUrl } from '../_shared/whoop.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const userId = await callerId(req);
  if (!userId) return json({ error: 'Sign in first.' }, 401);
  const { returnTo } = (await req.json().catch(() => ({}))) as { returnTo?: string };
  if (!returnTo || !allowedReturn(returnTo)) return json({ error: 'Unexpected return address.' }, 400);

  const db = admin();
  const state = randomState();
  // States older than an hour are never used.
  await db.from('whoop_oauth_state').delete().lt('created_at', new Date(Date.now() - 3_600_000).toISOString());
  const { error } = await db.from('whoop_oauth_state').insert({ state, user_id: userId, return_to: returnTo });
  if (error) return json({ error: error.message }, 500);
  return json({ url: authorizeUrl(env('WHOOP_CLIENT_ID'), env('WHOOP_REDIRECT_URI'), state) });
});
