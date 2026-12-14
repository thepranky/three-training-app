import { Text, type TextProps, type TextStyle } from 'react-native';
import { color, type } from '../theme';

export type TextVariant = keyof typeof type;

interface Props extends TextProps {
  variant?: TextVariant;
  tone?: 'ink' | 'muted' | 'quiet' | 'onSolid';
  tabular?: boolean;
}

const tones: Record<NonNullable<Props['tone']>, string> = {
  ink: color.ink,
  muted: color.inkMuted,
  quiet: color.inkQuiet,
  onSolid: color.onSolid,
};

/** Every piece of text in the app. Variants are the design system's type styles. */
export function AppText({ variant = 'body', tone = 'ink', tabular, style, ...rest }: Props) {
  const base: TextStyle = {
    ...type[variant],
    color: tones[tone],
    ...(tabular ? { fontVariant: ['tabular-nums'] as TextStyle['fontVariant'] } : {}),
  };
  return <Text {...rest} style={[base, style]} />;
}

/** Small uppercase mono label above a card's content. */
export function MonoLabel({ small, tone = 'muted', ...rest }: Omit<Props, 'variant'> & { small?: boolean }) {
  return <AppText variant={small ? 'labelSm' : 'label'} tone={tone} {...rest} />;
}
