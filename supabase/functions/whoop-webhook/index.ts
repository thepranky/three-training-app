// WHOOP's webhook (set in WHOOP's dashboard, model version v2): a recovery or sleep changed,
// so sync that member. Answers straight away and syncs in the background, as WHOOP asks.
import { admin, env } from '../_shared/server.ts';
import { CONNECTION_COLUMNS, syncConnection, type Connection } from '../_shared/sync.ts';
import { validSignature } from '../_shared/whoop.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response(null, { status: 405 });
  const body = await req.text();
  const ok = await validSignature(
    body,
    req.headers.get('X-WHOOP-Signature-Timestamp') ?? '',
    req.headers.get('X-WHOOP-Signature') ?? '',
    env('WHOOP_CLIENT_SECRET'),
  );
  if (!ok) return new Response(null, { status: 401 });

  const event = JSON.parse(body) as { user_id: number; type: string };
  if (!/^(recovery|sleep)\./.test(event.type)) return new Response(null, { status: 204 });

  const db = admin();
  const { data } = await db.from('whoop_connection').select(CONNECTION_COLUMNS).eq('whoop_user_id', event.user_id).maybeSingle();
  if (data) {
    const work = syncConnection(db, data as Connection).catch((e) => console.error('WHOOP webhook sync failed', e));
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
    else await work;
  }
  return new Response(null, { status: 204 });
});
