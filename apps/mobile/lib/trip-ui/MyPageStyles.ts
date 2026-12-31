import { StyleSheet } from 'react-native';
import { theme } from '../design';
import { V3_SCREEN_PADDING, V3_SECTION_GAP } from './SecondaryScreenRows';

// v3 My Page (parity/mock/14): 18dp canvas padding, 12dp section rhythm, flat white sections.
export const styles = StyleSheet.create({
  content: { alignItems: 'center', paddingHorizontal: V3_SCREEN_PADDING },
  column: { width: '100%', maxWidth: theme.layout.cardMaxW, gap: V3_SECTION_GAP },
  legalError: {
    color: theme.color.danger,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
});
