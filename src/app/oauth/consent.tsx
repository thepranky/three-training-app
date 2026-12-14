import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { GlassCard } from '../../components/GlassCard';
import { Pill } from '../../components/Pill';
import { Screen } from '../../components/Screen';
import { answerConsent, loadConsent, type ConsentRequest } from '../../data/claude';
import { color, space } from '../../theme';

const CAN = ['See your plan, training, recovery and predicted finish', 'Add, change, move and remove planned sessions', 'Set monthly goals'];

function leave(url: string) {
  if (Platform.OS === 'web') window.location.assign(url);
  else Linking.openURL(url);
}

// Letting Claude in (brief: "The connector needs authentication, since it holds personal health
// data"). Supabase's OAuth server sends the browser here when the connector is added; the answer
// goes back to whoever asked. Not drawn on the canvas; built from the design system's parts.
export default function ConsentScreen() {
  const { authorization_id: id } = useLocalSearchParams<{ authorization_id?: string }>();
  const [request, setRequest] = useState<ConsentRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    loadConsent(id).then(
      (r) => (r.kind === 'redirect' ? leave(r.url) : setRequest(r)),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [id]);

  async function answer(allow: boolean) {
    if (!id || busy) return;
    setBusy(true);
    try {
      leave(await answerConsent(id, allow));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const problem = id ? error : 'Start from Claude: add Three as a connector there.';
  return (
    <Screen photo="sport" tabBar={false} align="bottom">
      {problem ? (
        <GlassCard contentStyle={{ gap: space[4] }}>
          <AppText accessibilityLiveRegion="polite">{problem}</AppText>
          <Pill label="Go to Today" variant="ghost" onPress={() => router.replace('/')} />
        </GlassCard>
      ) : request?.kind !== 'ask' ? (
        <AppText tone="muted">Loading</AppText>
      ) : (
        <>
          <View style={{ gap: space[2], marginBottom: space[2] }}>
            <AppText variant="display" accessibilityRole="header">
              Let {request.clientName} in?
            </AppText>
            <AppText tone="muted">You’ll go back to {request.returnsTo}. Only allow this if you just asked for it there.</AppText>
          </View>
          <GlassCard contentStyle={{ gap: space[3] }}>
            {CAN.map((line, i) => (
              <View key={line} style={i ? { borderTopWidth: 1, borderTopColor: color.hairline, paddingTop: space[3] } : undefined}>
                <AppText>{line}</AppText>
              </View>
            ))}
            <AppText variant="small" tone="muted">
              Every change is listed in Plan, where you can undo it.
            </AppText>
          </GlassCard>
          <Pill label={busy ? 'One moment' : 'Allow'} block onPress={() => answer(true)} />
          <Pill label="Don’t allow" variant="ghost" onPress={() => answer(false)} />
        </>
      )}
    </Screen>
  );
}
