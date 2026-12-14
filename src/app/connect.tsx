import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { AppText } from '../components/AppText';
import { GlassCard } from '../components/GlassCard';
import { Pill } from '../components/Pill';
import { Screen } from '../components/Screen';
import { WhoopAction, WhoopNote, useWhoop } from '../components/WhoopConnect';
import { useAuth } from '../data/auth';
import { healthAvailable } from '../data/health';
import { finishSetup } from '../data/setup';
import { connectHealth } from '../data/sync';
import { color, space } from '../theme';

type HealthStatus =
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'connected'; imported: number }
  | { kind: 'error'; message: string };

// Setup, "Connect your data" (design canvas). Shown once after the first sign-in.
// The other setup steps (classes, starting point) arrive with their own build steps.
export default function ConnectScreen() {
  const { session } = useAuth();
  const [health, setHealth] = useState<HealthStatus>({ kind: 'idle' });
  const available = healthAvailable();
  const whoop = useWhoop();

  async function connect() {
    setHealth({ kind: 'working' });
    try {
      const result = await connectHealth();
      setHealth({ kind: 'connected', imported: result.imported });
    } catch (e) {
      setHealth({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <Screen photo="sport" tabBar={false} align="bottom">
      <View style={{ gap: space[2], marginBottom: space[2] }}>
        <AppText variant="display" accessibilityRole="header">
          Connect your data
        </AppText>
        <AppText tone="muted">Workouts come from Apple Health, recovery from WHOOP. You can change this later.</AppText>
      </View>

      <GlassCard contentStyle={{ gap: space[2] }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[3] }}>
          <View style={{ flex: 1 }}>
            <AppText>Apple Health</AppText>
            <AppText variant="caption" tone="muted" style={{ marginTop: 3 }}>
              Workouts, heart rate, swim distance
            </AppText>
          </View>
          <HealthAction status={health} available={available} onConnect={connect} />
        </View>
        {health.kind === 'connected' && (
          <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
            {health.imported === 1
              ? '1 workout from the last 8 weeks'
              : `${health.imported} workouts from the last 8 weeks`}
          </AppText>
        )}
        {health.kind === 'error' && (
          <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
            {health.message}
          </AppText>
        )}
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: space[3],
            borderTopWidth: 1,
            borderTopColor: color.hairline,
            paddingTop: space[3],
            marginTop: space[1],
          }}
        >
          <View style={{ flex: 1 }}>
            <AppText>WHOOP</AppText>
            <AppText variant="caption" tone="muted" style={{ marginTop: 3 }}>
              Recovery, sleep, strain
            </AppText>
          </View>
          <WhoopAction whoop={whoop} />
        </View>
        <WhoopNote whoop={whoop} />
      </GlassCard>

      <Pill
        label="Continue"
        block
        onPress={() => session && finishSetup(session.user.id)}
      />
    </Screen>
  );
}

function HealthAction({
  status,
  available,
  onConnect,
}: {
  status: HealthStatus;
  available: boolean;
  onConnect: () => void;
}) {
  if (!available) {
    return (
      <AppText variant="caption" tone="muted" style={{ textAlign: 'right', maxWidth: 140 }}>
        Not on this device
      </AppText>
    );
  }
  if (status.kind === 'connected') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke={color.ink} strokeWidth={1.5} aria-hidden>
          <Path d="M2 7.5l3 3 7-7" />
        </Svg>
        <AppText variant="small">Connected</AppText>
      </View>
    );
  }
  if (status.kind === 'working') return <AppText variant="small" tone="muted">Importing</AppText>;
  return <Pill label={status.kind === 'error' ? 'Try again' : 'Connect'} variant="ghost" onPress={onConnect} />;
}
