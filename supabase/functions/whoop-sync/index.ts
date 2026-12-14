// Brings recovery up to date. The app calls it for its user when it opens; the scheduled job
// calls it with the secret key for everyone connected.
import { admin, callerId, cors, isScheduler, json } from '../_shared/server.ts';
import { CONNECTION_COLUMNS, syncConnection, type Connection, type SyncResult } from '../_shared/sync.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = admin();
  const scheduled = isScheduler(req);
  const userId = scheduled ? null : await callerId(req);
  if (!scheduled && !userId) return json({ error: 'Sign in first.' }, 401);

  let query = db.from('whoop_connection').select(CONNECTION_COLUMNS);
  if (userId) query = query.eq('user_id', userId);
  const { data, error } = await query;
  if (error) return json({ error: error.message }, 500);
  if (!data.length) return json({ connected: false, days: 0 });

  let days = 0;
  const received: SyncResult['received'][] = [];
  const failures: string[] = [];
  for (const conn of data as Connection[]) {
    try {
      const result = await syncConnection(db, conn);
      days += result.days;
      received.push(result.received);
    } catch (e) {
      failures.push(e instanceof Error ? e.message : String(e));
    }
  }
  if (userId && failures.length) return json({ connected: true, error: failures[0] }, 502);
  return json({ connected: true, days, failed: failures.length, received });
});
