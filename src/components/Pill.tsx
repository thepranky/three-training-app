import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { color, fontFamily, radius } from '../theme';
import { AppText } from './AppText';

interface PillProps {
  label: string;
  onPress?: () => void;
  /** `solid` is the one primary action on a screen; `ghost` is secondary or cancel. */
  variant?: 'solid' | 'ghost';
  /** Full width at 52px, for the primary action. */
  block?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Pill({ label, onPress, variant = 'solid', block, style }: PillProps) {
  const solid = variant === 'solid';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        solid ? styles.solid : styles.ghost,
        block && styles.block,
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      <AppText
        tone={solid ? 'onSolid' : 'ink'}
        style={{ fontSize: 14, fontFamily: solid ? fontFamily.sans[500] : fontFamily.sans[400] }}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

interface ChipProps {
  label: string;
  selected?: boolean;
  /** Dashed border, for "add your own" or "current value". */
  dashed?: boolean;
  onPress?: () => void;
}

export function Chip({ label, selected, dashed, onPress }: ChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={[styles.chip, dashed && { borderStyle: 'dashed' }, selected && styles.chipSelected]}
    >
      <AppText
        tone={selected ? 'onSolid' : 'ink'}
        style={{ fontSize: 13.5, fontFamily: selected ? fontFamily.sans[500] : fontFamily.sans[400] }}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  solid: { backgroundColor: color.fillSolid },
  ghost: { borderWidth: 1, borderColor: color.rule },
  block: { minHeight: 52, alignSelf: 'stretch' },
  chip: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.rule,
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: color.fillSolid, borderColor: 'transparent' },
});
