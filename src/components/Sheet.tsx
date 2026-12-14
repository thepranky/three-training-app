import type { ReactNode } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, space } from '../theme';
import { AppText, MonoLabel } from './AppText';

/**
 * Body of a bottom sheet (canvas: "Change session"): scrolling content on the sheet fill,
 * with the actions pinned to the bottom. The sheet itself is the screen's formSheet presentation.
 */
export function Sheet({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: color.sheetFill }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: space[6], paddingHorizontal: space[5], paddingBottom: space[5], gap: 14 }}
      >
        {children}
      </ScrollView>
      {footer && (
        <View
          style={{
            paddingHorizontal: space[5],
            paddingTop: space[3],
            paddingBottom: Math.max(insets.bottom, space[5]),
            borderTopWidth: 1,
            borderTopColor: color.hairline,
          }}
        >
          {footer}
        </View>
      )}
    </View>
  );
}

/** A titled part of a sheet, divided from the one above by a hairline. */
export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: color.hairline, paddingTop: space[3], gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 20 }}>
        <MonoLabel small>{title}</MonoLabel>
        {action}
      </View>
      {children}
    </View>
  );
}

/** A labelled on/off switch, 44px tall. */
export function SwitchRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}>
      <AppText variant="small" tone="muted" style={{ flex: 1 }}>
        {label}
      </AppText>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: color.track, true: color.fillSolid }}
        thumbColor={value ? color.onSolid : color.ink}
        ios_backgroundColor={color.track}
        // The web switch takes its own prop for the "on" knob colour.
        {...({ activeThumbColor: color.onSolid } as object)}
      />
    </View>
  );
}

/** Chips in a wrapping row. */
export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {children}
    </View>
  );
}
