import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { color, radius } from '../theme';

const PATHS = {
  back: 'M10 3L5 8l5 5',
  forward: 'M6 3l5 5-5 5',
} as const;

/** 44px round outline button with a chevron, for previous/next and back. */
export function IconButton({
  icon,
  label,
  onPress,
  style,
}: {
  icon: keyof typeof PATHS;
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        {
          width: 44,
          height: 44,
          borderRadius: radius.pill,
          borderWidth: 1,
          borderColor: color.rule,
          alignItems: 'center',
          justifyContent: 'center',
        },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      <Svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke={color.ink} strokeWidth={1.5}>
        <Path d={PATHS[icon]} />
      </Svg>
    </Pressable>
  );
}
