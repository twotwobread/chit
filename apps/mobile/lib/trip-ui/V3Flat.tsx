import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { theme } from '../design';

/**
 * Pieces the shared v3 primitives (SecondaryScreenRows) do not cover for Today, Itinerary, Wallet and the
 * place editor: 78dp sheet rows (mock 04/12) and plain centred text actions (skip / undo).
 */
const v3 = theme.color.v3;

/** `.sheet .row`: 78dp row without dividers, used inside bottom sheets. */
export function V3SheetRow({
  accessibilityHint,
  accessibilityLabel,
  caption,
  disabled = false,
  expanded,
  icon,
  label,
  onPress,
  trailing,
}: {
  accessibilityHint?: string;
  accessibilityLabel?: string;
  caption?: string | null;
  disabled?: boolean;
  expanded?: boolean;
  icon?: ReactNode;
  label: string;
  onPress: () => void;
  trailing?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel ?? [label, caption].filter(Boolean).join(', ')}
      accessibilityRole="button"
      accessibilityState={{ disabled, ...(expanded === undefined ? null : { expanded }) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null, disabled ? styles.disabled : null]}
    >
      {icon}
      <View style={styles.body}>
        <Text style={styles.label}>{label}</Text>
        {caption ? <Text style={styles.caption}>{caption}</Text> : null}
      </View>
      {trailing}
    </Pressable>
  );
}

/** Plain centred text action (`center` in the mock), e.g. "이번 장소 건너뛰기 ›" or "되돌리기". */
export function V3TextAction({
  accessibilityHint,
  accessibilityLabel,
  disabled = false,
  label,
  onPress,
  style,
  textStyle,
}: {
  accessibilityHint?: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={12}
      onPress={onPress}
      style={({ pressed }) => [
        styles.textAction,
        pressed ? styles.pressed : null,
        disabled ? styles.disabled : null,
        style,
      ]}
    >
      <Text style={[styles.textActionLabel, textStyle]}>{label}</Text>
    </Pressable>
  );
}

/** Shared text styles for v3 notes and numeric h2 headings. */
export const v3Text = StyleSheet.create({
  caption: { color: v3.muted, fontFamily: theme.font.family.regular, fontSize: 14, lineHeight: 20 },
  h2Num: {
    color: v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 19,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.font.weight.bold,
    lineHeight: 24,
  },
  note: { color: v3.muted, fontFamily: theme.font.family.regular, fontSize: 13, lineHeight: 18, textAlign: 'center' },
});

const styles = StyleSheet.create({
  body: { flex: 1, minWidth: 0 },
  caption: { color: v3.muted, fontFamily: theme.font.family.regular, fontSize: 14, lineHeight: 20, marginTop: 3 },
  disabled: { opacity: 0.5 },
  label: {
    color: v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 16,
    fontWeight: theme.font.weight.bold,
    lineHeight: 23,
  },
  pressed: { opacity: 0.72 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 78 },
  textAction: { alignItems: 'center', alignSelf: 'center', justifyContent: 'center', minHeight: theme.layout.tapMin },
  textActionLabel: { color: v3.muted, fontFamily: theme.font.family.regular, fontSize: 14, lineHeight: 20 },
});
