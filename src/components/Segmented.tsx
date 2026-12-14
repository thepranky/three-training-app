import { Pressable, View } from 'react-native';
import { color, fontFamily, radius } from '../theme';
import { AppText } from './AppText';
import { GlassCard } from './GlassCard';

/** A glass pill holding two or three options, the selected one solid. E.g. Week / Month. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <GlassCard size="md" cornerRadius={radius.pill} padding={4}>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', gap: 2 }}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(o.value)}
              style={{
                paddingVertical: 9,
                paddingHorizontal: 16,
                borderRadius: radius.pill,
                backgroundColor: on ? color.fillSolid : 'transparent',
              }}
            >
              <AppText
                tone={on ? 'onSolid' : 'ink'}
                style={{ fontSize: 12.5, fontFamily: on ? fontFamily.sans[500] : fontFamily.sans[400] }}
              >
                {o.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </GlassCard>
  );
}
