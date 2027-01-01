import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { SurfaceFrame, type SurfaceFrameVariant } from '../foundation/surface-frame';
import { Wordmark } from './brand';
import { theme } from '../theme';

export type CardVariant = Extract<
  SurfaceFrameVariant,
  'content' | 'hero' | 'dark' | 'shelf' | 'memory' | 'ledger' | 'receipt'
>;

export function Card({
  children,
  style,
  variant = 'content',
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  variant?: CardVariant;
}) {
  return (
    <SurfaceFrame style={style} variant={variant}>
      {children}
    </SurfaceFrame>
  );
}

export type BrandStampSize = 'sm' | 'md' | 'lg';

const BRAND_STAMP_SIZE = {
  sm: 54,
  md: 70,
  lg: 92,
} as const;

export function BrandStamp({
  accessibilityLabel = 'chit 브랜드 로고',
  decorative = false,
  size = 'md',
  style,
}: {
  accessibilityLabel?: string;
  decorative?: boolean;
  size?: BrandStampSize;
  style?: StyleProp<ViewStyle>;
}) {
  const width = BRAND_STAMP_SIZE[size];

  return (
    <View
      accessible={!decorative}
      accessibilityElementsHidden={decorative}
      accessibilityLabel={decorative ? undefined : accessibilityLabel}
      accessibilityRole={decorative ? undefined : 'image'}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'auto'}
      style={[styles.brandStampWrap, { minHeight: width, minWidth: width }, style]}
    >
      <Wordmark width={width} />
    </View>
  );
}

export function ScreenBackground({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={styles.screenBackground}>
      <View style={[styles.screenContent, style]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  brandStampWrap: {
    alignItems: 'flex-start',
    justifyContent: 'center',
    position: 'relative',
  },
  screenBackground: {
    backgroundColor: theme.color.bg,
    flex: 1,
    overflow: 'hidden',
  },
  screenContent: {
    flex: 1,
    position: 'relative',
    width: '100%',
  },
});
