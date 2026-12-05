// Preserved values so nothing regresses on day 1.
// New keys (2xl/3xl/4xl) added for future use.
export const SPACING = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 20,
  xl: 32,
  '2xl': 40,
  '3xl': 56,
  '4xl': 72,
} as const;

// Page-level rhythm — this is what screens will import going forward.
export const SCREEN = {
  paddingX: 16,
  paddingTop: 16,
  sectionGap: 24,
  cardGap: 8,
  rowHeight: 56,
} as const;