import { BlurView } from 'expo-blur';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, fontFamily, radius, shadowGlass, space, withAlpha } from '../theme';
import { AppText } from './AppText';
import { BottomFade } from './BottomFade';

export const TAB_BAR_HEIGHT = 56;
const PILL_PADDING = 6;
/** How far the blurred fade reaches above the bar. */
const FADE_ABOVE = space[3];

/** Gap between the bar and the bottom of the screen. */
function barOffset(insetBottom: number): number {
  return Math.max(insetBottom, space[3]);
}

/** Room a scrolling screen leaves at its end so its last line clears the bar and its fade. */
export function tabBarClearance(insetBottom: number): number {
  return barOffset(insetBottom) + TAB_BAR_HEIGHT + FADE_ABOVE + space[3];
}

// Apple's own Liquid Glass on iOS 26 and later; a blurred glass pill everywhere else.
const nativeGlass = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** Four tabs in a glass pill, text only. Floats above a blurred fade and stays fixed while screens scroll. */
export function TabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const bottom = barOffset(insets.bottom);
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <BottomFade height={bottom + TAB_BAR_HEIGHT + FADE_ABOVE} />
      <View pointerEvents="box-none" style={{ marginHorizontal: space[5], marginBottom: bottom }}>
        <GlassPill>
          <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: space[1] }}>
            {state.routes.map((route, index) => {
              const focused = state.index === index;
              const label = descriptors[route.key].options.title ?? route.name;
              return (
                <Pressable
                  key={route.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: focused }}
                  onPress={() => {
                    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                    if (!focused && !event.defaultPrevented) navigateToTab(route.key);
                  }}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    justifyContent: 'center',
                    alignItems: 'center',
                    borderRadius: radius.pill,
                    backgroundColor: focused ? color.fillSolid : 'transparent',
                  }}
                >
                  <AppText
                    tone={focused ? 'onSolid' : 'muted'}
                    style={{ fontSize: 12.5, fontFamily: focused ? fontFamily.sans[500] : fontFamily.sans[400] }}
                  >
                    {label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </GlassPill>
      </View>
    </View>
  );
}

function GlassPill({ children }: { children: ReactNode }) {
  if (nativeGlass) {
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme="dark"
        isInteractive
        style={[styles.pill, { padding: PILL_PADDING }]}
      >
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[styles.pill, shadowGlass]}>
      <View style={[StyleSheet.absoluteFill, styles.clip]}>
        {/* Stronger than the cards' blur, so the bar reads as the top layer. */}
        <BlurView intensity={100} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: color.glassFill }]} />
        {/* Light catching the top edge, falling away towards the bottom. */}
        <LinearGradient
          colors={[withAlpha(color.ink, 0.14), withAlpha(color.ink, 0)]}
          locations={[0, 0.6]}
          style={StyleSheet.absoluteFill}
        />
      </View>
      <View style={{ padding: PILL_PADDING }}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  pill: { borderRadius: radius.pill },
  clip: {
    borderRadius: radius.pill,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.glassBorder,
  },
});
