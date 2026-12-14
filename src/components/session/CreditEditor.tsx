import { View } from 'react-native';
import type { ActivityType, SportBucket } from '../../data/types';
import { color, space } from '../../theme';
import { AppText, MonoLabel } from '../AppText';
import { NumberStepper } from '../NumberStepper';
import { SwitchRow } from '../Sheet';

const BUCKETS: { key: SportBucket; name: string }[] = [
  { key: 'swim', name: 'Swim' },
  { key: 'bike', name: 'Bike' },
  { key: 'run', name: 'Run' },
  { key: 'strength', name: 'Strength' },
];

export interface Credit {
  minutes: Record<SportBucket, number>;
  isHard: boolean;
}

export function creditFrom(activity: ActivityType): Credit {
  const m = activity.creditMinutes ?? {};
  return { minutes: { swim: m.swim ?? 0, bike: m.bike ?? 0, run: m.run ?? 0, strength: m.strength ?? 0 }, isHard: activity.isHard };
}

/** A class's credit profile (brief: "Class credit profiles"). Not drawn; built from the design system's parts. */
export function CreditEditor({ activity, credit, onChange }: { activity: ActivityType; credit: Credit; onChange: (c: Credit) => void }) {
  const total = Object.values(credit.minutes).reduce((a, b) => a + b, 0);
  return (
    <>
      <View>
        <MonoLabel small>Class</MonoLabel>
        <AppText variant="heading" accessibilityRole="header" style={{ marginTop: 4 }}>
          What {activity.name} counts as
        </AppText>
        <AppText variant="small" tone="muted" style={{ marginTop: 6 }}>
          Minutes of one class towards each sport, {total} min in all. Applies to every {activity.name}.
        </AppText>
      </View>
      {BUCKETS.map((b) => (
        <View
          key={b.key}
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderTopWidth: 1,
            borderTopColor: color.hairline,
            paddingTop: space[3],
          }}
        >
          <AppText>{b.name}</AppText>
          <NumberStepper
            label={`${b.name} minutes`}
            value={credit.minutes[b.key]}
            step={5}
            min={0}
            max={180}
            onChange={(v) => onChange({ ...credit, minutes: { ...credit.minutes, [b.key]: v } })}
            format={(v) => `${v} min`}
          />
        </View>
      ))}
      <View style={{ borderTopWidth: 1, borderTopColor: color.hairline, paddingTop: space[1] }}>
        <SwitchRow label="Counts as a hard session" value={credit.isHard} onChange={(v) => onChange({ ...credit, isHard: v })} />
      </View>
    </>
  );
}
