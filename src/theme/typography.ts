// Typography owns size / weight / line-height / tracking only.
// Color is applied by the component: [TYPOGRAPHY.h2, { color: COLORS.textPrimary }]
export const TYPOGRAPHY = {
  display: { fontSize: 30, fontWeight: '800', letterSpacing: -0.6, lineHeight: 36 },
  h1:      { fontSize: 24, fontWeight: '700', letterSpacing: -0.4, lineHeight: 30 },
  h2:      { fontSize: 19, fontWeight: '700', letterSpacing: -0.2, lineHeight: 25 },
  h3:      { fontSize: 16, fontWeight: '600', letterSpacing: -0.1, lineHeight: 22 },
  body:    { fontSize: 15, fontWeight: '400', lineHeight: 22 },
  bodySm:  { fontSize: 13, fontWeight: '400', lineHeight: 19 },
  label:   { fontSize: 12, fontWeight: '600', letterSpacing: 0.3, lineHeight: 16 },
  caption: { fontSize: 11, fontWeight: '500', letterSpacing: 0.2, lineHeight: 14 },
  button:  { fontSize: 15, fontWeight: '700', letterSpacing: 0.2 },
  tabBar:  { fontSize: 10, fontWeight: '600', letterSpacing: 0.2 },
} as const;

export type TypographyToken = keyof typeof TYPOGRAPHY;