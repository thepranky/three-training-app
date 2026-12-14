import { View } from 'react-native';
import type { PlanState } from '../data/usePlan';
import { formatSavedAt } from '../lib/format';
import { space } from '../theme';
import { AppText } from './AppText';
import { GlassCard } from './GlassCard';
import { Pill } from './Pill';
import { Separated } from './Separator';

/** One quiet line saying where the numbers come from, when it isn't fresh from the backend. */
export function DataNote({ state }: { state: Pick<PlanState, 'status' | 'sample' | 'savedAt'> }) {
  const items: string[] = [];
  if (state.sample) items.push('Sample data');
  if (state.status === 'offline') items.push('Offline', state.savedAt ? `Saved ${formatSavedAt(state.savedAt)}` : 'Not updated');
  if (items.length === 0) return null;
  return <Separated items={items} variant="label" tone="muted" />;
}

/** Shown in place of a screen's content when nothing could be loaded. */
export function LoadState({ state }: { state: Pick<PlanState, 'status' | 'error' | 'refresh'> }) {
  if (state.status === 'loading') {
    return (
      <View style={{ paddingVertical: space[6], alignItems: 'center' }} accessibilityLiveRegion="polite">
        <AppText tone="muted">Loading</AppText>
      </View>
    );
  }
  return (
    <GlassCard contentStyle={{ gap: space[3] }}>
      <AppText>Couldn’t load the plan.</AppText>
      {state.error && <AppText tone="muted">{state.error}</AppText>}
      <Pill label="Try again" variant="ghost" onPress={state.refresh} />
    </GlassCard>
  );
}
