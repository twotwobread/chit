import { StyleSheet } from 'react-native';

import { theme } from '../design';
import { V3_SCREEN_PADDING, V3_SECTION_GAP } from './SecondaryScreenRows';

const v3 = theme.color.v3;

export const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    flexGrow: 1,
    paddingBottom: 24,
    paddingHorizontal: V3_SCREEN_PADDING,
    // The poster keeps the mock's 10dp poster margin under the trip app bar.
    paddingTop: V3_SCREEN_PADDING + 10,
  },
  card: {
    gap: V3_SECTION_GAP,
    maxWidth: theme.layout.cardMaxW,
    width: '100%',
  },
  manageCard: {
    marginTop: 10,
  },
  promotionCard: {
    paddingTop: 24,
  },
  promotionBody: {
    color: v3.ink,
    fontFamily: theme.font.family.regular,
    fontSize: 16,
    lineHeight: 23,
    marginBottom: 9,
  },
  promotionForm: {
    gap: 8,
  },
  sectionHelper: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  textInput: {
    backgroundColor: v3.button.plain.bg,
    borderRadius: 15,
    color: v3.ink,
    fontFamily: theme.font.family.regular,
    fontSize: 16,
    height: 50,
    paddingHorizontal: 16,
  },
  message: {
    color: v3.ink,
    fontFamily: theme.font.family.regular,
    fontSize: 16,
    lineHeight: 23,
    textAlign: 'center',
  },
  successText: {
    color: v3.mint.fg,
    fontFamily: theme.font.family.semibold,
    fontSize: 14,
    fontWeight: theme.font.weight.semibold,
  },
  errorText: {
    color: theme.color.danger,
    fontFamily: theme.font.family.semibold,
    fontSize: 14,
    fontWeight: theme.font.weight.semibold,
  },
  errorTitle: {
    color: theme.color.danger,
    fontFamily: theme.font.family.bold,
    fontSize: 16,
    fontWeight: theme.font.weight.bold,
    textAlign: 'center',
  },
  dangerPanel: {
    gap: 8,
    paddingVertical: 16,
  },
  modalBackdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(22, 24, 30, 0.33)',
    flex: 1,
    justifyContent: 'center',
    padding: V3_SCREEN_PADDING,
  },
  modalCard: {
    backgroundColor: v3.section,
    borderRadius: 26,
    gap: 10,
    maxWidth: theme.layout.cardMaxW,
    padding: 20,
    width: '100%',
  },
  deleteTitle: {
    color: v3.ink,
    fontFamily: theme.font.family.display,
    fontSize: 19,
    lineHeight: 24,
    textAlign: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  flexButton: {
    flex: 1,
  },
});
