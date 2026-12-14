import { LinearGradient } from 'expo-linear-gradient';
import { Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import { usePhoto } from '../data/photo';
import type { PhotoSubject } from '../lib/photo';
import { blur, color } from '../theme';

// Black and white, 3:4, framed so the subject sits above Today's first card. Credits are in the README.
const PHOTOS: Record<PhotoSubject, ImageSourcePropType[]> = {
  swim: [require('../../assets/photos/swim-1.jpg'), require('../../assets/photos/swim-2.jpg'), require('../../assets/photos/swim-3.jpg')],
  bike: [require('../../assets/photos/bike-1.jpg'), require('../../assets/photos/bike-2.jpg'), require('../../assets/photos/bike-3.jpg')],
  run: [require('../../assets/photos/run-1.jpg'), require('../../assets/photos/run-2.jpg'), require('../../assets/photos/run-3.jpg')],
  strength: [
    require('../../assets/photos/strength-1.jpg'),
    require('../../assets/photos/strength-2.jpg'),
    require('../../assets/photos/strength-3.jpg'),
  ],
  rest: [require('../../assets/photos/rest-1.jpg'), require('../../assets/photos/rest-2.jpg'), require('../../assets/photos/rest-3.jpg')],
};

interface Props {
  /** `sport` is Today's photo; `quiet` is the blurred, darker version for Plan, Progress and Log. */
  variant?: 'sport' | 'quiet';
  /** What it's a photo of. Left out, it follows Today; null shows none, while the plan loads. */
  subject?: PhotoSubject | null;
}

export function PhotoBackground({ variant = 'sport', subject }: Props) {
  const photo = usePhoto();
  const shown = subject === undefined ? (photo.subject ?? 'swim') : subject;
  const source = shown && PHOTOS[shown][photo.number];
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: color.ground }]} pointerEvents="none" aria-hidden>
      {source && variant === 'sport' && (
        <View style={styles.top}>
          <Image source={source} style={styles.fill} resizeMode="cover" />
          {/* Darker on the left, under the countdown. */}
          <LinearGradient colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          {/* Fades into the ground behind the cards. */}
          <LinearGradient
            colors={['rgba(17,17,17,0.35)', 'rgba(17,17,17,0.05)', 'rgba(17,17,17,0.15)', color.ground]}
            locations={[0, 0.25, 0.55, 1]}
            style={StyleSheet.absoluteFill}
          />
        </View>
      )}
      {source && variant === 'quiet' && (
        <>
          <Image source={source} style={styles.fill} resizeMode="cover" blurRadius={blur.photo} />
          <LinearGradient colors={['rgba(17,17,17,0.55)', 'rgba(17,17,17,0.85)']} style={StyleSheet.absoluteFill} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { width: '100%', aspectRatio: 3 / 4, maxHeight: '100%' },
  fill: { width: '100%', height: '100%' },
});
