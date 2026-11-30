import { Platform, type TextStyle } from 'react-native';

/**
 * Pacenote design tokens. The UI is dark-first, like an in-car display at
 * night: deep blue-black surfaces, frosted glass panels floating over the
 * map, one electric route blue, and signal colours reserved for meaning
 * (green = go / gaining, red = stop / losing, amber = hazard).
 */
export const colors = {
  bg: '#05070B',
  bgRaised: '#0A0E15',
  surface: 'rgba(16, 20, 28, 0.78)',
  surfaceSolid: '#121722',
  surfaceHigh: '#1A2130',
  stroke: 'rgba(255, 255, 255, 0.08)',
  strokeStrong: 'rgba(255, 255, 255, 0.16)',
  highlight: 'rgba(255, 255, 255, 0.06)',

  text: '#F3F6FB',
  textDim: '#A3ADBD',
  textFaint: '#667185',

  accent: '#3D8BFF',
  accentDeep: '#1F5BD8',
  accentGlow: 'rgba(61, 139, 255, 0.45)',
  violet: '#7C5CFF',
  go: '#2EE6A6',
  goDeep: '#12A877',
  stop: '#FF4D5E',
  warn: '#FFB547',
  gold: '#FFD36B',
  silver: '#D3DCE8',
  bronze: '#E7A774',
} as const;

export const gradients = {
  accent: ['#4C97FF', '#3D6BFF', '#7C5CFF'] as const,
  go: ['#3BF0B4', '#12A877'] as const,
  stop: ['#FF6B79', '#E0283C'] as const,
  warn: ['#FFC870', '#FF8F3D'] as const,
  surface: ['rgba(255,255,255,0.10)', 'rgba(255,255,255,0.02)'] as const,
  scrim: ['rgba(5,7,11,0)', 'rgba(5,7,11,0.85)', '#05070B'] as const,
  gold: ['#FFE39A', '#E9B23F'] as const,
  silver: ['#F1F5FA', '#AEB9C9'] as const,
  bronze: ['#F6C49C', '#C27A45'] as const,
};

export const radius = { xs: 8, sm: 12, md: 18, lg: 24, xl: 32, pill: 999 } as const;
export const space = { xxs: 4, xs: 8, sm: 12, md: 16, lg: 20, xl: 28, xxl: 40 } as const;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  display: 'SpaceGrotesk_700Bold',
  displayMedium: 'SpaceGrotesk_500Medium',
} as const;

const tabular: TextStyle = { fontVariant: ['tabular-nums'] };

export const type = {
  hero: { fontFamily: fonts.display, fontSize: 40, lineHeight: 44, letterSpacing: -1.2, color: colors.text },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.6, color: colors.text },
  headline: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24, letterSpacing: -0.2, color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: colors.textDim },
  bodyStrong: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: colors.text },
  caption: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: colors.textDim },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    color: colors.textFaint,
  },
  timer: { fontFamily: fonts.display, fontSize: 56, lineHeight: 60, letterSpacing: -1.5, color: colors.text, ...tabular },
  stat: { fontFamily: fonts.display, fontSize: 22, lineHeight: 26, letterSpacing: -0.4, color: colors.text, ...tabular },
  mono: { fontFamily: fonts.displayMedium, fontSize: 15, lineHeight: 20, color: colors.text, ...tabular },
} satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof type;

/** Soft, layered shadow that reads as physical depth on both platforms. */
export function elevation(level: 1 | 2 | 3, color = '#000') {
  const map = {
    1: { y: 4, blur: 12, opacity: 0.35, android: 4 },
    2: { y: 10, blur: 24, opacity: 0.45, android: 10 },
    3: { y: 18, blur: 40, opacity: 0.55, android: 18 },
  }[level];
  return Platform.select({
    web: { boxShadow: `0px ${map.y}px ${map.blur}px rgba(0,0,0,${map.opacity})` },
    default: {
      shadowColor: color,
      shadowOffset: { width: 0, height: map.y },
      shadowRadius: map.blur / 2,
      shadowOpacity: map.opacity,
      elevation: map.android,
    },
  }) as object;
}

export function glow(color: string, size = 18) {
  return Platform.select({
    web: { boxShadow: `0px 0px ${size}px ${color}` },
    default: { shadowColor: color, shadowOffset: { width: 0, height: 0 }, shadowRadius: size / 2, shadowOpacity: 0.9 },
  }) as object;
}

/** HSL helper for per-track accent colours. */
export function hsl(h: number, s = 90, l = 62, a = 1) {
  return a === 1 ? `hsl(${h}, ${s}%, ${l}%)` : `hsla(${h}, ${s}%, ${l}%, ${a})`;
}

export const spring = {
  snappy: { damping: 18, stiffness: 260, mass: 0.7 },
  soft: { damping: 20, stiffness: 140, mass: 1 },
  bouncy: { damping: 11, stiffness: 180, mass: 0.8 },
} as const;
