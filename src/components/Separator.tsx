import { Fragment } from 'react';
import { View, type StyleProp, type TextStyle } from 'react-native';
import { color } from '../theme';
import { AppText, type TextVariant } from './AppText';

/** A 1px --rule line, 12px tall. Replaces dots, bullets and middots everywhere. */
export function Separator({ height = 12 }: { height?: number }) {
  return <View style={{ width: 1, height, backgroundColor: color.rule }} />;
}

interface SeparatedProps {
  items: string[];
  variant?: TextVariant;
  tone?: 'ink' | 'muted' | 'quiet';
  style?: StyleProp<TextStyle>;
}

/** `45 min | Zone 2 | 7–8 km`, drawn with Separator lines and 10px either side. */
export function Separated({ items, variant = 'small', tone = 'muted', style }: SeparatedProps) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessible accessibilityLabel={items.join(', ')}>
      {items.map((item, i) => (
        <Fragment key={`${i}-${item}`}>
          {i > 0 && <Separator />}
          <AppText variant={variant} tone={tone} style={style}>
            {item}
          </AppText>
        </Fragment>
      ))}
    </View>
  );
}
