import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  useWindowDimensions,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react-native';

import { theme } from '../design';

/**
 * Shared v3 primitives measured from the approved 360dp live mock (parity/mock/*.txt, reference/v3.css):
 * flat borderless white sections, 42dp rounded-square icon tiles, 64dp rows, Jua h1/h2/poster titles,
 * Pretendard for rows, captions, buttons, dates and amounts.
 */
const v3 = theme.color.v3;

export const V3_SCREEN_PADDING = 18;
export const V3_SECTION_GAP = 12;
export const V3_ICON_SIZE = 22;

export type IconTileTone = 'coral' | 'mint' | 'gold' | 'blue';

const toneColors: Record<IconTileTone, { bg: string; fg: string }> = {
  coral: v3.coral,
  mint: v3.mint,
  gold: v3.gold,
  blue: v3.blue,
};

export function iconTileColor(tone: IconTileTone): string {
  return toneColors[tone].fg;
}

export function IconTile({ children, tone = 'coral' }: { children: ReactNode; tone?: IconTileTone }) {
  return <View style={[styles.iconTile, { backgroundColor: toneColors[tone].bg }]}>{children}</View>;
}

/** 80dp hero tile used for empty states (`.hero`). */
export function V3Hero({ children, tone = 'coral' }: { children: ReactNode; tone?: IconTileTone }) {
  return <View style={[styles.hero, { backgroundColor: toneColors[tone].bg }]}>{children}</View>;
}

export type RowDisclosure = 'navigate' | 'expand' | 'collapse';
export type RowTrailingTone = 'span' | 'strong' | 'accent';

/** `.row`: icon tile, bold title + small caption, trailing span/strong/b, then a chevron. No separator lines. */
export function V3ListRow({
  accessibilityHint,
  accessibilityLabel,
  caption,
  disabled = false,
  disclosure,
  emphasis = false,
  icon,
  label,
  onPress,
  trailing,
  trailingTone = 'span',
}: {
  accessibilityHint?: string;
  accessibilityLabel?: string;
  caption?: string | null;
  disabled?: boolean;
  disclosure?: RowDisclosure;
  /** Tabular-number label for amount rows. */
  emphasis?: boolean;
  /** Kept for API compatibility; v3 rows never draw separator lines. */
  first?: boolean;
  icon?: ReactNode;
  label: string;
  onPress?: () => void;
  trailing?: ReactNode;
  trailingTone?: RowTrailingTone;
}) {
  const { width, fontScale } = useWindowDimensions();
  // Allow long amounts to use a full line before they squeeze the label off screen.
  const stackTrailing = typeof trailing === 'string' && (width / fontScale < 320 || trailing.length > 12);
  const DisclosureIcon =
    disclosure === 'expand' ? ChevronDown : disclosure === 'collapse' ? ChevronUp : disclosure ? ChevronRight : null;
  const content = (
    <>
      {icon}
      <View style={styles.body}>
        <Text style={[styles.label, emphasis ? styles.labelEmphasis : null]}>{label}</Text>
        {caption ? <Text style={styles.caption}>{caption}</Text> : null}
        {stackTrailing ? <Text style={trailingStyles[trailingTone]}>{trailing}</Text> : null}
      </View>
      {stackTrailing ? null : typeof trailing === 'string' ? (
        <Text style={trailingStyles[trailingTone]}>{trailing}</Text>
      ) : (
        trailing
      )}
      {DisclosureIcon ? <DisclosureIcon color={v3.chevron} size={17} strokeWidth={2} /> : null}
    </>
  );

  if (!onPress) {
    return (
      <View accessibilityLabel={accessibilityLabel} accessible={Boolean(accessibilityLabel)} style={styles.row}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{
        disabled,
        ...(disclosure === 'expand' || disclosure === 'collapse' ? { expanded: disclosure === 'collapse' } : null),
      }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null, disabled ? styles.disabled : null]}
    >
      {content}
    </Pressable>
  );
}

/** `section`: flat white card, radius 22, 8/16 padding, no border or shadow. */
export function V3Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** `label`: small Pretendard Bold eyebrow above the h1. */
export function V3Label({ children }: { children: ReactNode }) {
  return <Text style={styles.eyebrow}>{children}</Text>;
}

/** `h1`: Jua 27. Numeric parts can be nested with `<V3Num>` so they render in Pretendard Bold. */
export function V3Title({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.title}>
      {children}
    </Text>
  );
}

/** `.num`: Pretendard Bold tabular digits that inherit the surrounding size. */
export function V3Num({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.num, style]}>{children}</Text>;
}

/** `h2` with an optional trailing `span` action. */
export function V3SectionHeader({
  action,
  title,
}: {
  action?: { label: string; onPress: () => void; accessibilityLabel?: string; disabled?: boolean };
  title: string;
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      {action ? (
        <Pressable
          accessibilityLabel={action.accessibilityLabel ?? action.label}
          accessibilityRole="button"
          disabled={action.disabled}
          hitSlop={12}
          onPress={action.onPress}
          style={({ pressed }) => [pressed ? styles.pressed : null, action.disabled ? styles.disabled : null]}
        >
          <Text style={styles.sectionActionText}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** `.poster`: sage card with Jua 25 copy, top-right icon and a Pretendard caption. */
export function V3Poster({
  accessibilityLabel,
  caption,
  children,
  icon,
  onPress,
  style,
}: {
  accessibilityLabel?: string;
  caption?: string | null;
  children: ReactNode;
  icon?: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const content = (
    <>
      <View style={styles.posterBody}>
        {typeof children === 'string' ? <Text style={styles.posterTitle}>{children}</Text> : children}
        {caption ? <Text style={styles.posterCaption}>{caption}</Text> : null}
      </View>
      {icon ? <View style={styles.posterIcon}>{icon}</View> : null}
    </>
  );
  if (!onPress) {
    return (
      <View
        accessibilityLabel={accessibilityLabel}
        accessible={Boolean(accessibilityLabel)}
        style={[styles.poster, style]}
      >
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.poster, style, pressed ? styles.pressed : null]}
    >
      {content}
    </Pressable>
  );
}

export const v3PosterIconColor = v3.poster.icon;
export const v3PosterTextStyle = {
  color: v3.ink,
  fontFamily: theme.font.family.display,
  fontSize: 25,
  lineHeight: 31,
} as const;

export type V3ButtonTone = 'primary' | 'pale' | 'plain';

const buttonTones: Record<V3ButtonTone, { bg: string; fg: string }> = {
  primary: { bg: v3.button.primary, fg: v3.button.onPrimary },
  pale: v3.button.pale,
  plain: v3.button.plain,
};

export function v3ButtonColor(tone: V3ButtonTone): string {
  return buttonTones[tone].fg;
}

/** `.btn`: 50dp, radius 15, Pretendard Bold 16, optional leading 19dp icon. */
export function V3Button({
  accessibilityHint,
  accessibilityLabel,
  disabled = false,
  icon,
  label,
  loading = false,
  loadingLabel,
  onPress,
  style,
  tone = 'primary',
}: {
  accessibilityHint?: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  icon?: ReactNode;
  label: string;
  loading?: boolean;
  loadingLabel?: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  tone?: V3ButtonTone;
}) {
  const colors = buttonTones[tone];
  const inactive = disabled || loading;
  const visibleLabel = loading ? (loadingLabel ?? label) : label;
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel ?? visibleLabel}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: inactive }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: colors.bg },
        pressed && !inactive ? styles.pressed : null,
        inactive ? styles.disabled : null,
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={colors.fg} size="small" /> : icon}
      <Text style={[styles.buttonText, { color: colors.fg }]}>{visibleLabel}</Text>
    </Pressable>
  );
}

/** `center`: muted 14 caption inside a section. */
export function V3CenterText({ children }: { children: ReactNode }) {
  return <Text style={styles.center}>{children}</Text>;
}

/** Scroll content style for v3 secondary screens: 18dp canvas padding and 12dp section spacing. */
export const v3ScrollContentStyle = {
  gap: V3_SECTION_GAP,
  paddingBottom: 24,
  paddingHorizontal: V3_SCREEN_PADDING,
  paddingTop: V3_SCREEN_PADDING,
} as const;

/** Groups rows that sit directly on the canvas so they stack without the section gap. */
export function V3RowGroup({ children }: { children: ReactNode }) {
  return <View>{children}</View>;
}

/** `footer`: canvas-coloured bar pinned under the scroll view. */
export function V3Footer({ bottomInset, children }: { bottomInset: number; children: ReactNode }) {
  return <View style={[styles.footer, { paddingBottom: 24 + bottomInset }]}>{children}</View>;
}

const trailingStyles = StyleSheet.create({
  accent: {
    color: v3.accent,
    fontFamily: theme.font.family.bold,
    fontSize: 14,
    fontWeight: theme.font.weight.bold,
  },
  span: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
  },
  strong: {
    color: v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 14,
    fontWeight: theme.font.weight.bold,
  },
});

const styles = StyleSheet.create({
  body: {
    flex: 1,
  },
  button: {
    alignItems: 'center',
    borderRadius: 15,
    flexDirection: 'row',
    gap: 6,
    minHeight: 50,
    justifyContent: 'center',
    marginVertical: 8,
    paddingHorizontal: 16,
  },
  buttonText: {
    flexShrink: 1,
    textAlign: 'center',
    fontFamily: theme.font.family.bold,
    fontSize: 16,
    fontWeight: theme.font.weight.bold,
  },
  caption: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 3,
  },
  card: {
    alignSelf: 'stretch',
    backgroundColor: v3.section,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  center: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 14,
    marginTop: 10,
    textAlign: 'center',
  },
  disabled: {
    opacity: 0.5,
  },
  eyebrow: {
    color: v3.accent,
    fontFamily: theme.font.family.bold,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.font.weight.bold,
    lineHeight: 20,
    // Screens stack with a 12dp gap; the mock keeps the h1 3dp under the label.
    marginBottom: -(V3_SECTION_GAP - 3),
  },
  footer: {
    backgroundColor: v3.canvas,
    paddingHorizontal: V3_SCREEN_PADDING,
    paddingTop: 8,
  },
  hero: {
    alignItems: 'center',
    alignSelf: 'center',
    borderRadius: 32,
    height: 80,
    justifyContent: 'center',
    marginBottom: 4,
    marginTop: 14,
    width: 80,
  },
  iconTile: {
    alignItems: 'center',
    borderRadius: 16,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  label: {
    color: v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 16,
    fontWeight: theme.font.weight.bold,
    lineHeight: 23,
  },
  labelEmphasis: {
    fontVariant: ['tabular-nums'],
  },
  num: {
    fontFamily: theme.font.family.bold,
    fontVariant: ['tabular-nums'],
    fontWeight: theme.font.weight.bold,
  },
  poster: {
    alignSelf: 'stretch',
    backgroundColor: v3.poster.bg,
    borderRadius: 23,
    minHeight: 116,
    paddingHorizontal: 16,
    paddingVertical: 26,
  },
  posterBody: {
    paddingRight: 56,
  },
  posterCaption: {
    color: v3.poster.caption,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 16,
  },
  posterIcon: {
    position: 'absolute',
    right: 15,
    top: 18,
  },
  posterTitle: v3PosterTextStyle,
  pressed: {
    opacity: 0.72,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    minHeight: 64,
  },
  sectionActionText: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
  },
  sectionHeader: {
    alignItems: 'center',
    alignSelf: 'stretch',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 2,
    // h2 sits 22dp under the previous section and 10dp above the next (12dp stack gap included).
    marginBottom: 10 - V3_SECTION_GAP,
    marginTop: 22 - V3_SECTION_GAP,
  },
  sectionTitle: {
    color: v3.ink,
    fontFamily: theme.font.family.display,
    fontSize: 19,
    lineHeight: 24,
  },
  title: {
    color: v3.ink,
    fontFamily: theme.font.family.display,
    fontSize: 27,
    lineHeight: 34,
    // 20dp to the first section once the 12dp stack gap is added.
    marginBottom: 20 - V3_SECTION_GAP,
  },
});
