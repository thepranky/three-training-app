import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import { color } from '../theme';

interface Props {
  /** `sport` is Today's photo; `quiet` is the more blurred version for Plan, Progress and Log. */
  variant?: 'sport' | 'quiet';
}

/**
 * Stand-in for the black-and-white motion photo until the real photos exist
 * (three per sport, sourced by the owner). Same tones as the design canvas stand-in,
 * plus the vertical darkening that keeps the lower half calm enough for cards.
 */
export function PhotoBackground({ variant = 'sport' }: Props) {
  const tones =
    variant === 'sport'
      ? ([color.photoLight, color.photoMid, color.ground] as const)
      : ([color.photoMid, color.ground, color.ground] as const);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" aria-hidden>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color.ground }]} />
      <LinearGradient
        colors={tones}
        locations={variant === 'sport' ? [0, 0.35, 0.8] : [0, 0.7, 1]}
        start={{ x: 0.3, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['rgba(0,0,0,0.2)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.5)']}
        locations={[0, 0.2, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
