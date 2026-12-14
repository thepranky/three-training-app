import { View } from 'react-native';
import type { SessionSteps } from '../data/types';
import { intensityHeight, shapeBlocks, shapeDescription, type Intensity } from '../lib/shape';
import { color } from '../theme';
import { MonoLabel } from './AppText';

const fills: Record<Intensity, string> = {
  easy: color.fillLow,
  steady: color.fillMid,
  hard: color.fillSolid,
};

interface Props {
  steps: SessionSteps;
  /** 52 on cards, 70 on the session detail screen. */
  height?: number;
}

/** Blocks left to right: width = duration, height = intensity. Labels below in mono. */
export function WorkoutShape({ steps, height = 52 }: Props) {
  const blocks = shapeBlocks(steps);
  const corner = height >= 70 ? 5 : 4;
  return (
    <View>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={shapeDescription(steps)}
        style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height }}
      >
        {blocks.map((b, i) => (
          <View
            key={i}
            style={{
              flexGrow: b.durationMin,
              flexBasis: 0,
              height: Math.round(height * intensityHeight[b.intensity]),
              borderRadius: corner,
              backgroundColor: fills[b.intensity],
            }}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }} aria-hidden>
        <MonoLabel small>Warm-up</MonoLabel>
        <MonoLabel small>{steps.mainLabel}</MonoLabel>
        <MonoLabel small>Cool-down</MonoLabel>
      </View>
    </View>
  );
}
