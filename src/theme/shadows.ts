import { Platform } from 'react-native';

export const SHADOWS = Platform.select({
  ios: {
    none: {},
    sm: { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.18, shadowRadius: 2 },
    md: { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.28, shadowRadius: 10 },
    lg: { shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.35, shadowRadius: 18 },
    primary: { shadowColor: '#FF7A00', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 10 },
  },
  android: {
    none: {},
    sm: { elevation: 2 },
    md: { elevation: 4 },
    lg: { elevation: 8 },
    primary: { elevation: 8, shadowColor: '#FF7A00' },
  },
  default: { none: {}, sm: {}, md: {}, lg: {}, primary: {} },
})!;