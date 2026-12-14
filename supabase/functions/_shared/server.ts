// Helpers for the edge functions: the admin client, who is calling, and CORS for the web build.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set. See README, "WHOOP".`);
  return value;
}

/** The project's secret keys: the new default ones, and the legacy service role key. */
function secretKeys(): string[] {
  const keys: string[] = [];
  const json = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (json) {
    try {
      keys.push(...Object.values(JSON.parse(json) as Record<string, string>));
    } catch {
      // Not JSON: ignore and fall back to the legacy key.
    }
  }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) keys.push(legacy);
  return keys.filter(Boolean);
}

/** A client that bypasses row-level security, for tokens and for writing recovery. */
export function admin(): SupabaseClient {
  const [key] = secretKeys();
  return createClient(env('SUPABASE_URL'), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function bearer(req: Request): string | null {
  return req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? null;
}

/** The signed-in user calling from the app, or null. */
export async function callerId(req: Request): Promise<string | null> {
  const token = bearer(req);
  if (!token) return null;
  const { data, error } = await admin().auth.getUser(token);
  return error || !data.user ? null : data.user.id;
}

/** The scheduled job, which calls with the project's secret key. */
export function isScheduler(req: Request): boolean {
  const presented = req.headers.get('apikey') ?? bearer(req);
  return !!presented && secretKeys().includes(presented);
}

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

/** A short random string for the OAuth state. */
export function randomState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
