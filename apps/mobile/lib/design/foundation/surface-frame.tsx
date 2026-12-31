import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { theme } from '../theme';

export type SurfaceFrameVariant = 'content' | 'hero' | 'dark' | 'shelf' | 'graphite' | 'memory' | 'ledger' | 'receipt';

export type SurfaceFrameProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  variant?: SurfaceFrameVariant;
};

export function SurfaceFrame({ children, style, variant = 'content' }: SurfaceFrameProps) {
  return <View style={[styles.frame, surfaceFrameVariantStyle(variant), style]}>{children}</View>;
}

function surfaceFrameVariantStyle(variant: SurfaceFrameVariant): StyleProp<ViewStyle> {
  if (variant === 'hero') {
    return styles.hero;
  }
  if (variant === 'dark') {
    return styles.dark;
  }
  if (variant === 'shelf') {
    return styles.shelf;
  }
  if (variant === 'graphite') {
    return styles.graphite;
  }
  if (variant === 'memory') {
    return styles.memory;
  }
  if (variant === 'ledger') {
    return styles.ledger;
  }
  if (variant === 'receipt') {
    return styles.receipt;
  }
  return null;
}

const styles = StyleSheet.create({
  dark: {
    backgroundColor: theme.color.shellHighest,
  },
  frame: {
    backgroundColor: theme.color.surface,
    borderRadius: theme.radius.lg,
    gap: theme.layout.gapCard,
    maxWidth: theme.layout.cardMaxW,
    padding: theme.space[5],
    width: '100%',
  },
  graphite: {
    backgroundColor: theme.color.surfaceSoft,
  },
  ledger: {
    backgroundColor: theme.color.ledgerSurface,
  },
  memory: {
    backgroundColor: theme.color.memorySurface,
  },
  hero: {
    backgroundColor: theme.color.surface,
    borderRadius: theme.radius.xl,
    gap: theme.space[5],
    padding: theme.space[6],
  },
  receipt: {
    backgroundColor: theme.color.receiptSurface,
  },
  shelf: {
    backgroundColor: theme.color.surfaceSunken,
  },
});
