import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AppText, MonoLabel } from '../components/AppText';
import { Pill } from '../components/Pill';
import { Sheet } from '../components/Sheet';
import { undoClaudeChange } from '../data/claude';
import { useClaudeChanges } from '../data/usePlan';
import { formatSavedAt } from '../lib/format';
import { color, space } from '../theme';

const close = () => (router.canGoBack() ? router.back() : router.replace('/plan'));

// What Claude changed, each with Undo (brief: "Every change made through the connector is logged
// with a one-tap undo in the app"). Not drawn on the canvas; built from the sheets' parts.
export default function ClaudeChangesSheet() {
  const { data, status } = useClaudeChanges();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; message: string } | null>(null);

  async function undo(id: string) {
    if (busy) return;
    setBusy(id);
    setProblem(null);
    try {
      await undoClaudeChange(id);
    } catch (e) {
      setProblem({ id, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet footer={<Pill label="Close" variant="ghost" block onPress={close} />}>
      <View>
        <MonoLabel small>Last 2 weeks</MonoLabel>
        <AppText variant="heading" accessibilityRole="header" style={{ marginTop: 4 }}>
          Changes by Claude
        </AppText>
      </View>
      {!data?.length && (
        <AppText tone="muted">{status === 'loading' ? 'Loading' : status === 'error' ? 'Couldn’t load the changes.' : 'None.'}</AppText>
      )}
      <View>
        {data?.map((c, i) => (
          <View key={c.id} style={{ paddingVertical: space[3], borderTopWidth: i ? 1 : 0, borderTopColor: color.hairline, gap: space[2] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}>
              <View style={{ flex: 1 }}>
                <AppText tone={c.undone ? 'muted' : 'ink'}>{c.summary}</AppText>
                <AppText variant="caption" tone="muted" style={{ marginTop: 3 }}>
                  {formatSavedAt(c.createdAt)}
                </AppText>
              </View>
              {c.undone ? (
                <AppText variant="small" tone="muted">
                  Undone
                </AppText>
              ) : (
                <Pill label={busy === c.id ? 'Undoing' : 'Undo'} variant="ghost" onPress={() => undo(c.id)} />
              )}
            </View>
            {problem?.id === c.id && (
              <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
                {problem.message}
              </AppText>
            )}
          </View>
        ))}
      </View>
    </Sheet>
  );
}
