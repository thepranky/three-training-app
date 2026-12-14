// Claude's side of the app: undoing what it changed, and letting it in (the OAuth consent screen).
import { supabase, dataSource } from './backend';
import { notifyDataChanged } from './events';
import { refreshProgress } from './progress';

export async function undoClaudeChange(id: string): Promise<void> {
  try {
    await dataSource.undoClaudeChange(id);
  } finally {
    notifyDataChanged();
  }
  // A goal put back may need its best worked out again.
  await refreshProgress();
}

export type ConsentRequest = { kind: 'ask'; clientName: string; returnsTo: string } | { kind: 'redirect'; url: string };

/** Who is asking for access. Already allowed before: straight back to them. */
export async function loadConsent(authorizationId: string): Promise<ConsentRequest> {
  if (!supabase) throw new Error('This needs the backend; the app is on sample data.');
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !data) throw new Error('This request has expired. Start again from Claude.');
  if (!('authorization_id' in data)) return { kind: 'redirect', url: data.redirect_url };
  return { kind: 'ask', clientName: data.client.name, returnsTo: new URL(data.redirect_uri).host };
}

/** Allows or refuses; returns where to go next. */
export async function answerConsent(authorizationId: string, allow: boolean): Promise<string> {
  if (!supabase) throw new Error('This needs the backend; the app is on sample data.');
  const { oauth } = supabase.auth;
  const options = { skipBrowserRedirect: true };
  const { data, error } = allow
    ? await oauth.approveAuthorization(authorizationId, options)
    : await oauth.denyAuthorization(authorizationId, options);
  if (error || !data) throw new Error('This request has expired. Start again from Claude.');
  return data.redirect_url;
}
