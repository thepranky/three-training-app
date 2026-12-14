// The app's only source of colours, type, spacing, radii and blur.
// Values come from tokens.json, copied unchanged from the design system
// (https://claude.ai/artifact/QBTuaqy2ZKLT8RCrFcdHEa). Update that file, not this one.
import type { TextStyle } from 'react-native';
import tokens from './tokens.json';

type TokenList = { tokens: { name: string; value: string }[] };

function byName(list: TokenList): Record<string, string> {
  return Object.fromEntries(list.tokens.map((t) => [t.name, t.value]));
}

function px(value: string): number {
  return parseFloat(value);
}

const colorMap = byName(tokens.color as TokenList);

export const color = {
  ground: colorMap['ground'],
  groundDeep: colorMap['ground-deep'],
  photoLight: colorMap['photo-light'],
  photoMid: colorMap['photo-mid'],
  ink: colorMap['ink'],
  inkMuted: colorMap['ink-muted'],
  inkQuiet: colorMap['ink-quiet'],
  glassFill: colorMap['glass-fill'],
  glassBorder: colorMap['glass-border'],
  glassHighlight: colorMap['glass-highlight'],
  sheetFill: colorMap['sheet-fill'],
  hairline: colorMap['hairline'],
  rule: colorMap['rule'],
  track: colorMap['track'],
  fillLow: colorMap['fill-low'],
  fillMid: colorMap['fill-mid'],
  fillSolid: colorMap['fill-solid'],
  onSolid: colorMap['on-solid'],
} as const;

/** A token colour (#rrggbb) at the given opacity, for fades that start transparent. */
export function withAlpha(hex: string, alpha: number): string {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${hex.slice(0, 7)}${a}`;
}

const spacingMap = byName(tokens.spacing);
export const space = {
  1: px(spacingMap['space-1']),
  2: px(spacingMap['space-2']),
  3: px(spacingMap['space-3']),
  4: px(spacingMap['space-4']),
  5: px(spacingMap['space-5']),
  6: px(spacingMap['space-6']),
} as const;

const radiusMap = byName(tokens.radius);
export const radius = {
  sm: px(radiusMap['radius-sm']),
  md: px(radiusMap['radius-md']),
  lg: px(radiusMap['radius-lg']),
  sheet: px(radiusMap['radius-sheet']),
  pill: px(radiusMap['radius-pill']),
} as const;

const blurMap = byName(tokens.blur);
export const blur = {
  glass: px(blurMap['blur-glass']),
  photo: px(blurMap['blur-photo']),
} as const;

// Loaded weights. Inter 300–600 and JetBrains Mono 400–500, as the brand book sets.
export const fontFamily = {
  sans: {
    300: 'Inter_300Light',
    400: 'Inter_400Regular',
    500: 'Inter_500Medium',
    600: 'Inter_600SemiBold',
  },
  mono: {
    400: 'JetBrainsMono_400Regular',
    500: 'JetBrainsMono_500Medium',
  },
} as const;

type TypeStyleToken = {
  name: string;
  fontSize: string;
  lineHeight: number | string;
  fontWeight: number;
  letterSpacing?: string;
};

// iOS cuts off letters taller than their line, so a line is never shorter than this. The design
// system's display size asks for 0.9, which browsers allow to overflow.
const MIN_LINE_HEIGHT = 1.05;

function toTextStyle(family: 'sans' | 'mono', s: TypeStyleToken): TextStyle {
  const size = px(s.fontSize);
  const lineHeight = Math.max(MIN_LINE_HEIGHT * size, typeof s.lineHeight === 'number' ? s.lineHeight * size : px(s.lineHeight));
  const letterSpacing = s.letterSpacing?.endsWith('em')
    ? parseFloat(s.letterSpacing) * size
    : s.letterSpacing
      ? px(s.letterSpacing)
      : undefined;
  const weight = s.fontWeight as keyof (typeof fontFamily)[typeof family];
  return {
    fontFamily: fontFamily[family][weight] ?? fontFamily[family][400],
    fontSize: size,
    lineHeight: Math.round(lineHeight * 100) / 100,
    ...(letterSpacing !== undefined ? { letterSpacing } : {}),
    ...(family === 'mono' ? { textTransform: 'uppercase' as const } : {}),
  };
}

const typeStyles: Record<string, TextStyle> = {};
for (const group of tokens.type.groups) {
  for (const style of group.styles as TypeStyleToken[]) {
    typeStyles[style.name] = toTextStyle(group.family as 'sans' | 'mono', style);
  }
}

export const type = {
  displayXl: typeStyles['display-xl'],
  display: typeStyles['display'],
  title: typeStyles['title'],
  heading: typeStyles['heading'],
  body: typeStyles['body'],
  small: typeStyles['small'],
  caption: typeStyles['caption'],
  label: typeStyles['label'],
  labelSm: typeStyles['label-sm'],
} as const;

// --shadow-glass: "inset 0 1px 0 <glass-highlight>, 0 20px 40px rgba(0,0,0,0.25)".
// React Native cannot draw inset shadows, so GlassCard draws the inset part as a top highlight line.
export const shadowGlass = {
  boxShadow: (tokens.shadow.tokens[0].value.split(/,(?![^(]*\))/)[1] ?? '').trim(),
} as const;
