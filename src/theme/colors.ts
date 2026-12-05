export const COLORS = {
  // Surfaces — layered dark greys (calm, never pure black except accent bars)
  background:    '#0B0C0E',
  surface:       '#141518',
  surfaceRaised: '#1B1D21',
  overlay:       'rgba(0,0,0,0.72)',

  // Borders — hairlines
  border:        '#272A2F',
  borderSubtle:  '#1E2024',

  // Text — off-white + two muted tiers
  textPrimary:   '#F3F4F6',
  textSecondary: '#9CA1A8',
  textTertiary:  '#6A6F76',
  textInverse:   '#0B0C0E',

  // Brand — single orange, locked
  primary:       '#FF7A00',
  primaryMuted:  'rgba(255,122,0,0.12)',
  primaryBorder: 'rgba(255,122,0,0.35)',

  // Semantic
  success:       '#4ADE80',
  danger:        '#F45B5B',
  warning:       '#FBBF24',
  liveRed:       '#FF3B30',
  liveMuted:     'rgba(255,59,48,0.15)',

  // Legacy aliases (keeps existing screens compiling — remove during migration)
  textPrimaryOld: '#FFFFFF',
} as const;

export type ColorToken = keyof typeof COLORS;