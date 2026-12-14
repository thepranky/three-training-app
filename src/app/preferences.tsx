import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { AppText, MonoLabel } from '../components/AppText';
import { Pill } from '../components/Pill';
import { Sheet } from '../components/Sheet';
import { usePreferencesFile } from '../data/usePlan';
import { formatDayShort } from '../lib/dates';
import { settingLines } from '../lib/preferences';
import { color, space } from '../theme';

const close = () => (router.canGoBack() ? router.back() : router.replace('/plan'));

// My training preferences: what each new month is built from, notes for Claude, and what I've
// changed in practice. Claude changes it through the connector; undo is in "Changes by Claude".
export default function PreferencesSheet() {
  const { data, status } = usePreferencesFile();
  return (
    <Sheet footer={<Pill label="Close" variant="ghost" block onPress={close} />}>
      <View style={{ gap: space[2] }}>
        <AppText variant="heading" accessibilityRole="header">
          Training preferences
        </AppText>
        <AppText tone="muted">New months are built from these. Ask Claude to change them.</AppText>
      </View>
      {!data ? (
        <AppText tone="muted">{status === 'error' ? 'Couldn’t load your preferences.' : 'Loading'}</AppText>
      ) : (
        <>
          <Section title="Settings" empty="">
            {settingLines(data.preferences).map((l) => (
              <Row key={l.label} text={l.label} value={l.value} />
            ))}
          </Section>
          <Section title="Notes" empty="No notes yet.">
            {data.preferences.notes.map((n) => (
              <Row key={`${n.on}-${n.text}`} text={n.text} caption={`${n.by === 'claude' ? 'Claude' : 'You'}, ${formatDayShort(n.on)}`} />
            ))}
          </Section>
          <Section title="What you’ve changed lately" empty="Nothing yet. Moves, swaps and skips show here.">
            {data.learned.map((c) => (
              <Row key={c.text} text={c.text} value={c.times === 1 ? 'Once' : `${c.times} times`} />
            ))}
          </Section>
        </>
      )}
    </Sheet>
  );
}

function Section({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <View>
      <MonoLabel small accessibilityRole="header" style={{ marginBottom: space[1] }}>
        {title}
      </MonoLabel>
      {children.length ? children : <AppText tone="muted">{empty}</AppText>}
    </View>
  );
}

function Row({ text, value, caption }: { text: string; value?: string; caption?: string }) {
  return (
    <View
      accessible
      style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[3], paddingVertical: space[3], borderTopWidth: 1, borderTopColor: color.hairline }}
    >
      <View style={{ flex: 1 }}>
        <AppText>{text}</AppText>
        {caption && (
          <AppText variant="caption" tone="muted" style={{ marginTop: 3 }}>
            {caption}
          </AppText>
        )}
      </View>
      {value && <AppText tone="muted">{value}</AppText>}
    </View>
  );
}
