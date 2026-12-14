import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import { color, withAlpha } from '../theme';

interface Props {
  height: number;
}

// A light touch: two faint blur bands, stronger at the bottom edge, and a gentle darkening.
// It reaches only a little above the tab bar, so the content above stays easy to read.
const BANDS = [1, 0.6];
const BAND_INTENSITY = 3;

/** Content scrolling under the tab bar blurs and fades out instead of meeting a hard edge. */
export function BottomFade({ height }: Props) {
  return (
    <View pointerEvents="none" aria-hidden style={[styles.wrap, { height }]}>
      {BANDS.map((share) => (
        <BlurView
          key={share}
          intensity={BAND_INTENSITY}
          tint="dark"
          style={[styles.band, { height: height * share }]}
        />
      ))}
      <LinearGradient
        colors={[withAlpha(color.groundDeep, 0), withAlpha(color.groundDeep, 0.45)]}
        locations={[0, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  band: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
