import type { ReactNode } from 'react';
import { Modal, PanResponder, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { theme } from '../design';
import { KeyboardAwareFormScrollView } from './KeyboardAwareFormScrollView';
import { StickyActionFooter, useStickyActionFooterLayout } from './StickyActionFooter';

export type BottomSheetProps = {
  visible: boolean;
  presentation?: 'standard' | 'detail' | 'shortDetail' | 'map';
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  footerActionCount?: number;
  footerKeyboardMinClearance?: number;
  scrollable?: boolean;
  showCloseButton?: boolean;
};

export function BottomSheet({
  children,
  footer,
  footerActionCount = 1,
  footerKeyboardMinClearance,
  onClose,
  scrollable = false,
  presentation = 'standard',
  showCloseButton = true,
  visible,
}: BottomSheetProps) {
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const isDetail = presentation === 'detail' || presentation === 'shortDetail';
  const detailHeight = height < 670 || fontScale > 1.2 ? '86%' : presentation === 'shortDetail' ? '55%' : '68%';
  const swipe = isDetail
    ? PanResponder.create({
        onMoveShouldSetPanResponder: (_, { dx, dy }) => dy > 8 && dy > Math.abs(dx),
        onPanResponderRelease: (_, { dy }) => {
          if (dy > 44) onClose();
        },
      }).panHandlers
    : undefined;
  const footerLayout = useStickyActionFooterLayout({
    actionCount: footerActionCount,
    minClearance: footerKeyboardMinClearance,
  });

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.root}>
        <Pressable accessibilityLabel="닫기" accessibilityRole="button" onPress={onClose} style={styles.scrim} />
        <View
          style={[
            styles.sheet,
            scrollable ? styles.scrollableSheet : null,
            isDetail ? { height: detailHeight } : null,
            presentation === 'map'
              ? { height: '100%', maxHeight: '100%', paddingTop: Math.max(insets.top, theme.space[5]) }
              : null,
            { paddingBottom: footer ? 0 : Math.max(insets.bottom, theme.space[6]) },
          ]}
        >
          {showCloseButton ? (
            <Pressable
              accessibilityLabel="닫기"
              accessibilityRole="button"
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.closeButton, pressed ? styles.pressed : null]}
            >
              <X color={theme.color.textMuted} size={19} strokeWidth={2.2} />
            </Pressable>
          ) : null}
          {isDetail ? (
            <View style={styles.dragArea} {...swipe}>
              <View style={styles.grabber} />
            </View>
          ) : (
            <View style={styles.grabber} />
          )}
          {scrollable ? (
            <KeyboardAwareFormScrollView
              bounces={false}
              contentContainerStyle={styles.scrollContent}
              keyboardFixedBottomOffset={footer ? footerLayout.keyboardFixedBottomOffset : undefined}
              keyboardMinClearance={footer ? footerLayout.keyboardMinClearance : undefined}
              showsVerticalScrollIndicator={false}
              style={styles.scrollArea}
            >
              {children}
            </KeyboardAwareFormScrollView>
          ) : (
            children
          )}
          {footer ? (
            <StickyActionFooter actionCount={footerActionCount} layout={footerLayout}>
              {footer}
            </StickyActionFooter>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  closeButton: {
    alignItems: 'center',
    backgroundColor: theme.color.surfaceSoft,
    borderColor: theme.color.borderDefault,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    height: 36,
    justifyContent: 'center',
    position: 'absolute',
    right: theme.space[5],
    top: theme.space[4],
    width: 36,
    zIndex: 1,
    ...theme.shadow.xs,
  },
  dragArea: { paddingTop: theme.space[2], justifyContent: 'center' },
  grabber: {
    alignSelf: 'center',
    backgroundColor: theme.color.borderStrong,
    borderRadius: theme.radius.pill,
    height: 5,
    marginBottom: theme.space[5],
    width: 44,
  },
  pressed: {
    opacity: 0.7,
  },
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: theme.space[2],
  },
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: theme.color.ink[900],
    opacity: 0.42,
  },
  sheet: {
    backgroundColor: theme.color.shellElevated,
    borderColor: theme.color.borderDefault,
    borderTopLeftRadius: theme.radius['2xl'],
    borderTopRightRadius: theme.radius['2xl'],
    borderWidth: 1,
    maxHeight: '86%',
    paddingHorizontal: theme.space[6],
    paddingTop: theme.space[4],
    ...theme.shadow.lg,
  },
  scrollableSheet: {
    height: '86%',
  },
});
