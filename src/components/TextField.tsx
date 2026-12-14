import { TextInput, type TextInputProps } from 'react-native';
import { color, radius, space, type } from '../theme';

/** A text box in the design system's style: body text, a rule border, 52px tall or more. */
export function TextField({ style, multiline, ...rest }: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor={color.inkQuiet}
      multiline={multiline}
      style={[
        {
          ...type.body,
          color: color.ink,
          minHeight: multiline ? 72 : 52,
          paddingHorizontal: space[4],
          paddingVertical: multiline ? space[3] : 0,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: color.rule,
          textAlignVertical: multiline ? 'top' : 'center',
        },
        style,
      ]}
      {...rest}
    />
  );
}
