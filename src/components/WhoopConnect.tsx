import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { onDataChanged } from '../data/events';
import { connectWhoop, whoopStatus, type WhoopStatus } from '../data/whoop';
import { color } from '../theme';
import { AppText } from './AppText';
import { Pill } from './Pill';

type Action = { kind: 'idle' } | { kind: 'working' } | { kind: 'done'; days: number } | { kind: 'error'; message: string };

/** WHOOP's status, and connecting it. */
export function useWhoop() {
  const [status, setStatus] = useState<WhoopStatus | null>(null);
  const [action, setAction] = useState<Action>({ kind: 'idle' });
  const load = useCallback(() => {
    whoopStatus().then(setStatus, () => setStatus(null));
  }, []);
  useEffect(() => {
    load();
    return onDataChanged(load);
  }, [load]);

  const connect = async () => {
    setAction({ kind: 'working' });
    const result = await connectWhoop().catch(
      (e: unknown): Awaited<ReturnType<typeof connectWhoop>> => ({ kind: 'error', message: e instanceof Error ? e.message : String(e) }),
    );
    if (result.kind === 'connected') setAction({ kind: 'done', days: result.days });
    else if (result.kind === 'error') setAction({ kind: 'error', message: result.message });
    else setAction({ kind: 'idle' });
    load();
  };
  return { status, action, connect };
}

/** Canvas, Setup "Connect your data": "Connect", then a tick and "Connected". */
export function WhoopAction({ whoop }: { whoop: ReturnType<typeof useWhoop> }) {
  const { status, action, connect } = whoop;
  if (status && !status.available) {
    return (
      <AppText variant="caption" tone="muted" style={{ textAlign: 'right', maxWidth: 140 }}>
        Needs the backend
      </AppText>
    );
  }
  if (status?.connected) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke={color.ink} strokeWidth={1.5} aria-hidden>
          <Path d="M2 7.5l3 3 7-7" />
        </Svg>
        <AppText variant="small">Connected</AppText>
      </View>
    );
  }
  if (action.kind === 'working') return <AppText variant="small" tone="muted">Connecting</AppText>;
  return <Pill label={action.kind === 'error' ? 'Try again' : 'Connect'} variant="ghost" onPress={connect} />;
}

/** A line under the row: what the first sync brought in, or what went wrong. */
export function WhoopNote({ whoop }: { whoop: ReturnType<typeof useWhoop> }) {
  const { status, action } = whoop;
  const text =
    action.kind === 'error'
      ? action.message
      : action.kind === 'done'
        ? action.days === 1
          ? '1 day of recovery from the last 30'
          : `${action.days} days of recovery from the last 30`
        : status?.connected && status.lastError
          ? status.lastError
          : null;
  if (!text) return null;
  return (
    <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
      {text}
    </AppText>
  );
}
