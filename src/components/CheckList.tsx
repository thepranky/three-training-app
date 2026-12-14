import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { CheckLine } from '../lib/change';
import { color, radius, space } from '../theme';
import { AppText, MonoLabel } from './AppText';

/** The sheet's week check (canvas): a tick for a rule kept, a dash for something to know. */
export function CheckList({ lines, title = 'Week check' }: { lines: CheckLine[]; title?: string }) {
  if (lines.length === 0) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        borderRadius: radius.md - 2,
        backgroundColor: color.glassFill,
        borderWidth: 1,
        borderColor: color.hairline,
        paddingVertical: 14,
        paddingHorizontal: space[4],
        gap: space[2],
      }}
    >
      <MonoLabel small>{title}</MonoLabel>
      {lines.map((l) => (
        <View key={l.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke={l.kind === 'ok' ? color.ink : color.inkMuted} strokeWidth={1.5} aria-hidden>
            <Path d={l.kind === 'ok' ? 'M2 7.5l3 3 7-7' : 'M2 7h10'} />
          </Svg>
          <AppText variant="small" tone={l.kind === 'ok' ? 'ink' : 'muted'} style={{ flex: 1 }}>
            {l.text}
          </AppText>
        </View>
      ))}
    </View>
  );
}
