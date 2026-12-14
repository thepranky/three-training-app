import { View } from 'react-native';
import { color, radius } from '../theme';
import { AppText } from './AppText';

interface Props {
  label: string;
  /** Current value as text, e.g. "1,100 m". Ignored when met. */
  value: string;
  /** 0 to 1. */
  progress: number;
  /** 6px only when the bar is the card's hero. */
  hero?: boolean;
}

/** A 4px bar: --track behind, --ink fill. A met goal fills fully and says "Met". */
export function ProgressBar({ label, value, progress, hero }: Props) {
  const met = progress >= 1;
  const height = hero ? 6 : 4;
  const pct = Math.max(0, Math.min(1, progress)) * 100;
  return (
    <View accessible accessibilityLabel={`${label}, ${met ? 'met' : `${value}, ${Math.round(pct)}%`}`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
        <AppText variant="small">{label}</AppText>
        <AppText variant="small" tone={met ? 'ink' : 'muted'}>
          {met ? 'Met' : value}
        </AppText>
      </View>
      <View style={{ height, borderRadius: radius.pill, backgroundColor: color.track }}>
        <View style={{ height, width: `${pct}%`, borderRadius: radius.pill, backgroundColor: color.ink }} />
      </View>
    </View>
  );
}
