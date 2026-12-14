import { useState } from 'react';
import { Platform, TextInput, View } from 'react-native';
import { AppText, MonoLabel } from '../components/AppText';
import { GlassCard } from '../components/GlassCard';
import { Pill } from '../components/Pill';
import { Screen } from '../components/Screen';
import { sendLink, useLinkError } from '../data/auth';
import { color, radius, space, type } from '../theme';

// Not drawn on the canvas; built from the design system's parts.
// Sign in with a link sent by email, so no password. Supabase's built-in email can't send a code.
export default function SignInScreen() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linkError = useLinkError();

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title="Sign in" tabBar={false} align="bottom">
      <GlassCard contentStyle={{ gap: space[4] }}>
        {!sent ? (
          <>
            <MonoLabel>Email</MonoLabel>
            <TextInput
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              accessibilityLabel="Email"
              placeholderTextColor={color.inkQuiet}
              style={input}
            />
            <Pill
              label={busy ? 'Sending' : 'Send link'}
              block
              onPress={() => run(async () => {
                await sendLink(email.trim());
                setSent(true);
              })}
            />
          </>
        ) : (
          <>
            <MonoLabel>Check your email</MonoLabel>
            <AppText tone="muted">
              Open the link sent to {email.trim()} {Platform.OS === 'web' ? 'in this browser' : 'on this phone'} to sign in.
            </AppText>
            <Pill label="Use another email" variant="ghost" onPress={() => setSent(false)} />
          </>
        )}
        {(error ?? linkError) && (
          <View accessibilityLiveRegion="polite">
            <AppText tone="muted">{error ?? linkError}</AppText>
          </View>
        )}
      </GlassCard>
    </Screen>
  );
}

const input = {
  ...type.body,
  color: color.ink,
  minHeight: 52,
  paddingHorizontal: space[4],
  borderRadius: radius.md,
  borderWidth: 1,
  borderColor: color.rule,
} as const;
