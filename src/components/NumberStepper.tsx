import { Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { color, radius } from '../theme';
import { AppText } from './AppText';

interface Props {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  /** How the value reads, e.g. `${v} min`. */
  format?: (value: number) => string;
}

/** − value + with 44px targets, for minutes and effort. */
export function NumberStepper({ label, value, onChange, step = 1, min = 0, max = 999, format = String }: Props) {
  const button = (sign: -1 | 1) => {
    const next = Math.min(max, Math.max(min, value + sign * step));
    const disabled = next === value;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${sign < 0 ? 'Less' : 'More'} ${label}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => onChange(next)}
        hitSlop={4}
        style={({ pressed }) => ({
          width: 36,
          height: 36,
          borderRadius: radius.pill,
          borderWidth: 1,
          borderColor: color.rule,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.35 : pressed ? 0.7 : 1,
        })}
      >
        <Svg width={12} height={12} viewBox="0 0 12 12" fill="none" stroke={color.ink} strokeWidth={1.5} aria-hidden>
          <Path d={sign < 0 ? 'M1 6h10' : 'M6 1v10M1 6h10'} />
        </Svg>
      </Pressable>
    );
  };
  return (
    <View
      accessible={false}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
      accessibilityLabel={`${label}: ${format(value)}`}
    >
      {button(-1)}
      <AppText tabular style={{ minWidth: 52, textAlign: 'center' }} accessibilityLiveRegion="polite">
        {format(value)}
      </AppText>
      {button(1)}
    </View>
  );
}

/** A label on the left and a stepper on the right, 44px tall or more. */
export function StepperRow(props: Props) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 }}>
      <AppText style={{ flexShrink: 1 }}>{props.label}</AppText>
      <NumberStepper {...props} />
    </View>
  );
}
