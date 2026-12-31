import type { ReactNode } from 'react';
import { Modal, PanResponder, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { BlurView } from 'expo-blur';
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { theme } from '../design';
import { itineraryWalletColors } from '../design/itinerary-wallet-colors';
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
  /** v3 flat sheet (mocks 04/12): no border or shadow, radius 26, 24x2 handle, blurred dim veil. */
  flat?: boolean;
  scrollable?: boolean;
  showCloseButton?: boolean;
};

export function BottomSheet({
  children,
  footer,
  footerActionCount = 1,
  footerKeyboardMinClearance,
  flat = false,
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
        {flat ? (
          <BlurView
            experimentalBlurMethod="dimezisBlurView"
            intensity={18}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            tint="dark"
          />
        ) : null}
        <Pressable
          accessibilityLabel="닫기"
          accessibilityRole="button"
          onPress={onClose}
          style={flat ? styles.flatScrim : styles.scrim}
        />
        <View
          style={[
            styles.sheet,
            flat ? styles.flatSheet : null,
            scrollable ? styles.scrollableSheet : null,
            isDetail ? { height: detailHeight } : null,
            presentation === 'map'
              ? { height: '100%', maxHeight: '100%', paddingTop: Math.max(insets.top, theme.space[5]) }
              : null,
            { paddingBottom: footer ? 0 : Math.max(insets.bottom, flat ? 26 : theme.space[6]) },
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
              <View style={flat ? styles.flatGrabber : styles.grabber} />
            </View>
          ) : flat ? (
            <View style={styles.flatGrabberArea}>
              <View style={styles.flatGrabber} />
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
            <StickyActionFooter
              actionCount={footerActionCount}
              innerStyle={flat ? styles.flatFooterInner : undefined}
              layout={footerLayout}
              style={flat ? styles.flatFooter : undefined}
            >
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
  // Mock 04/12 `.sheet center`: 35dp handle row (2dp margins) holding a 24x2 bar.
  flatFooter: {
    backgroundColor: theme.color.v3.section,
    borderTopWidth: 0,
    elevation: 0,
    paddingHorizontal: 20,
    shadowOpacity: 0,
  },
  flatFooterInner: { gap: 10 },
  flatGrabber: {
    alignSelf: 'center',
    backgroundColor: itineraryWalletColors.sheetHandle,
    borderRadius: 1,
    height: 2,
    width: 24,
  },
  flatGrabberArea: { height: 35, justifyContent: 'center', marginVertical: 2 },
  flatScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: itineraryWalletColors.sheetVeil,
  },
  flatSheet: {
    backgroundColor: theme.color.v3.section,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 0,
    elevation: 0,
    paddingHorizontal: 20,
    paddingTop: 0,
    shadowOpacity: 0,
  },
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
