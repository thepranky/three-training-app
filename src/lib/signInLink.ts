// What a link back into the app says about signing in: the one-time code to swap for a session,
// or what went wrong. Supabase puts the code in the query and errors in the fragment.
export type SignInLink = { kind: 'code'; code: string } | { kind: 'error'; message: string } | null;

export function readSignInLink(url: string): SignInLink {
  const [beforeHash, hash = ''] = url.split('#');
  const query = new URLSearchParams(beforeHash.split('?')[1] ?? '');
  // WHOOP's sign-in also comes back to the app; that isn't ours to read.
  if (query.has('whoop')) return null;
  const fragment = new URLSearchParams(hash);
  const errorCode = query.get('error_code') ?? fragment.get('error_code');
  const error = query.get('error') ?? fragment.get('error');
  if (errorCode || error) {
    return {
      kind: 'error',
      message: errorCode === 'otp_expired' ? 'That link has expired or was already used. Send a new one.' : 'That link didn’t work. Send a new one.',
    };
  }
  const code = query.get('code');
  return code ? { kind: 'code', code } : null;
}
