import type { Session as AuthSession } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { readSignInLink } from '../lib/signInLink';
import { supabase } from './backend';

/**
 * The signed-in user, when there's a backend. `ready` is false until the stored
 * sign-in has been read. Without a backend there's nothing to sign in to.
 */
export function useAuth(): { ready: boolean; needsSignIn: boolean; session: AuthSession | null } {
  const [ready, setReady] = useState(!supabase);
  const [session, setSession] = useState<AuthSession | null>(null);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    // Opened from the emailed link: finish that first, so Sign in doesn't flash up.
    Linking.getInitialURL()
      .then((url) => (url ? openSignInLink(url) : undefined))
      .then(() => client.auth.getSession())
      .then(({ data }) => setSession(data.session))
      .finally(() => setReady(true));
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    const links = Linking.addEventListener('url', ({ url }) => void openSignInLink(url));
    return () => {
      data.subscription.unsubscribe();
      links.remove();
    };
  }, []);

  return { ready, needsSignIn: !!supabase && !session, session };
}

// The last link's problem, for the Sign in screen.
let linkError: string | null = null;
const listeners = new Set<(message: string | null) => void>();

function setLinkError(message: string | null) {
  linkError = message;
  listeners.forEach((l) => l(message));
}

/** Why the last sign-in link failed, if it did. */
export function useLinkError(): string | null {
  const [error, setError] = useState(linkError);
  useEffect(() => {
    listeners.add(setError);
    return () => void listeners.delete(setError);
  }, []);
  return error;
}

/** Signs in with the emailed link. Other links into the app are left alone. */
async function openSignInLink(url: string): Promise<void> {
  const link = readSignInLink(url);
  if (!supabase || !link) return;
  // The code works once; a reload shouldn't try it again.
  if (Platform.OS === 'web') window.history.replaceState(null, '', window.location.pathname);
  if (link.kind === 'error') return setLinkError(link.message);
  const { error } = await supabase.auth.exchangeCodeForSession(link.code).catch((e: unknown) => ({ error: e }));
  setLinkError(error ? 'That link only works on the device and browser that asked for it. Send a new one from here.' : null);
}

/** Emails a link that opens the app signed in. */
export async function sendLink(email: string): Promise<void> {
  if (!supabase) return;
  setLinkError(null);
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      // Only the existing account can sign in; this is a one-person app.
      shouldCreateUser: false,
      // Allowed in Supabase's redirect URLs (README): three:// and the local web address.
      emailRedirectTo: Linking.createURL('/'),
    },
  });
  if (error) {
    throw new Error(
      error.code === 'otp_disabled'
        ? 'There’s no account with that email.'
        : error.code === 'over_email_send_rate_limit'
          ? 'Too many emails for now. Supabase sends two an hour; try again later.'
          : error.message,
    );
  }
}
