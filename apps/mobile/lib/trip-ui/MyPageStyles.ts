import { StyleSheet } from 'react-native';
import { theme } from '../design';
const { color, space, font, radius, layout } = theme;
export const styles = StyleSheet.create({
  content: { alignItems: 'center', paddingHorizontal: space[6] },
  column: { width: '100%', maxWidth: layout.cardMaxW, gap: space[5] },
  title: { fontSize: theme.font.size.headline, fontWeight: font.weight.bold, color: color.textStrong },
  section: { gap: space[3], marginTop: space[2] },
  profile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    backgroundColor: color.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.borderSubtle,
    padding: space[5],
  },
  grow: { flex: 1, gap: space[1] },
  name: { fontSize: font.size.body, fontWeight: font.weight.bold, color: color.textStrong },
  meta: { fontSize: font.size.caption, color: color.textMuted },
  link: { fontSize: font.size.caption, color: color.textBody, fontWeight: font.weight.semibold },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  toggle: { minHeight: layout.tapMin, minWidth: layout.tapMin, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[4], padding: space[4], minHeight: layout.tapMin },
  divider: { borderTopWidth: 1, borderColor: color.borderSubtle },
  date: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: space[2],
    minWidth: layout.tapMin,
    borderWidth: 1,
    borderRadius: radius.md,
    borderColor: color.borderSubtle,
  },
  pressed: { opacity: 0.72 },
  legalError: { color: color.danger, padding: space[4] },
});
