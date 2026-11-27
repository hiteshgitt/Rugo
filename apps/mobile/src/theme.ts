import { Platform } from 'react-native';

/** Rugo's look: calm mist gradient, deep ink, a soft indigo–violet–peach orb and a violet accent. */
export const theme = {
  gradient: ['#B9C7D4', '#CBD6D8', '#DDE4DD'] as const,
  ink: '#22252E',
  inkSoft: '#3C4150',
  muted: '#6A7180',
  glass: 'rgba(255,255,255,0.55)',
  glassStrong: 'rgba(255,255,255,0.78)',
  glassBorder: 'rgba(255,255,255,0.7)',
  accent: ['#8C7BF5', '#C2B6FF'] as const,
  accentInk: '#3A2F8F',
  orb: { indigo: '#3B3C9C', violet: '#8F80EE', peach: '#F2A57A', cream: '#F6EEE6' },
  danger: '#A63A33',
  success: '#2F7D62',
  radius: { card: 22, pill: 999 },
  serif: Platform.select({ ios: 'Georgia', default: 'serif' }),
};
