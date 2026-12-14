import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { blur, color, radius, shadowGlass, space } from '../theme';

interface Props {
  children: ReactNode;
  /** `lg` for full-width cards, `md` for half-width cards and strips. */
  size?: 'lg' | 'md';
  /** Corner radius override, e.g. `radius.pill` for the tab bar. */
  cornerRadius?: number;
  padding?: number;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

// expo-blur's intensity runs 1–100; --blur-glass is 28px.
const GLASS_INTENSITY = Math.min(100, blur.glass * 2);

/** The single surface for data. Never nest glass inside glass. */
export function GlassCard({ children, size = 'lg', cornerRadius, padding, style, contentStyle, accessibilityLabel }: Props) {
  const r = cornerRadius ?? (size === 'lg' ? radius.lg : radius.md);
  const pad = padding ?? (size === 'lg' ? space[5] : space[4]);
  return (
    <View style={[{ borderRadius: r }, shadowGlass, style]} accessibilityLabel={accessibilityLabel}>
      <View style={[styles.clip, { borderRadius: r }]}>
        <BlurView intensity={GLASS_INTENSITY} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: color.glassFill }]} />
        {/* Inset top highlight from --shadow-glass. */}
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.highlight, { borderRadius: r }]} />
        <View style={[{ padding: pad }, contentStyle]}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.glassBorder,
  },
  highlight: {
    borderTopWidth: 1,
    borderTopColor: color.glassHighlight,
  },
});
