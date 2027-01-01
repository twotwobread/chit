import { useEffect, useRef, useState } from 'react';
import { useWalletSwipe } from './useWalletSwipe';
import { BlurView } from 'expo-blur';
import { dockBottom, dockHeight } from './floating-dock-layout';
import * as Haptics from 'expo-haptics';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../design';
import { InteractiveSurface } from '../design/foundation/interactive-surface';
export function TabDock<T extends { id: string; label: string }>({
  items,
  selected,
  renderIcon,
  onPress,
  accessory,
  onSwipeUp,
  overlay = false,
}: {
  items: readonly T[];
  selected?: string;
  renderIcon: (item: T, focused: boolean) => React.ReactNode;
  onPress: (item: T, focused: boolean) => void;
  accessory?: React.ReactNode;
  onSwipeUp?: () => void;
  overlay?: boolean;
}) {
  const index = items.findIndex((item) => item.id === selected);
  const insets = useSafeAreaInsets();
  const swipeHandlers = useWalletSwipe(onSwipeUp);
  const [width, setWidth] = useState(0);
  const [opaque, setOpaque] = useState(Platform.OS === 'ios');
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let alive = true;
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setOpaque);
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then((v) => {
        if (alive) setOpaque(v);
      })
      .catch(() => {});
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  const [reduce, setReduce] = useState(true);
  const position = useRef(new Animated.Value(index)).current,
    pop = useRef(new Animated.Value(1)).current;
  const previous = useRef(selected);
  useEffect(() => {
    let active = true;
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (active) setReduce(v);
      })
      .catch(() => {});
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  useEffect(() => {
    const dest = index,
      changed = selected !== previous.current;
    previous.current = selected;
    if (reduce || !changed) {
      position.setValue(dest);
      pop.setValue(1);
      return;
    }
    pop.setValue(0);
    const animation = Animated.parallel([
      Animated.timing(position, {
        toValue: dest,
        duration: 310,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(pop, { toValue: 1, duration: 360, easing: Easing.linear, useNativeDriver: true }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [selected, index, reduce, pop, position]);
  return (
    <View
      pointerEvents="box-none"
      style={
        overlay
          ? [styles.overlay, { bottom: dockBottom(insets.bottom) }]
          : { alignItems: 'center', paddingTop: 4, paddingBottom: dockBottom(insets.bottom) }
      }
    >
      {accessory}
      <View {...swipeHandlers} style={[styles.bar, { width: items.length * 88 }]}>
        {!opaque && Platform.OS === 'ios' && (
          <BlurView pointerEvents="none" intensity={10} tint="light" style={StyleSheet.absoluteFill} />
        )}
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: opaque ? theme.color.surface : theme.color.chit.dockGlass },
          ]}
        />
        <View style={styles.track} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {width > 0 && index >= 0 && (
            <Animated.View
              accessible={false}
              pointerEvents="none"
              style={[
                styles.lane,
                {
                  width: width / items.length,
                  transform: [
                    {
                      translateX: position.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0, width / items.length],
                      }),
                    },
                  ],
                },
              ]}
            >
              <View style={styles.pill} />
            </Animated.View>
          )}
          {items.map((tab) => {
            const focused = selected === tab.id;
            return (
              <InteractiveSurface
                key={tab.id}
                accessibilityLabel={tab.label}
                accessibilityRole="tab"
                selected={focused}
                style={styles.button}
                onPress={() => {
                  if (!focused && (Platform.OS === 'ios' || Platform.OS === 'android'))
                    void Haptics.selectionAsync().catch(() => {});
                  onPress(tab, focused);
                }}
              >
                <Animated.View
                  style={
                    focused
                      ? {
                          transform: [
                            {
                              translateY: pop.interpolate({
                                inputRange: [0, 0.25, 0.58, 1],
                                outputRange: [0, 0, -3, 0],
                              }),
                            },
                            {
                              scaleY: pop.interpolate({
                                inputRange: [0, 0.25, 0.58, 1],
                                outputRange: [1, 0.86, 1.09, 1],
                              }),
                            },
                          ],
                        }
                      : undefined
                  }
                >
                  {renderIcon(tab, focused)}
                </Animated.View>
                <Text style={[styles.label, { color: theme.color.shellHighest }]}>{tab.label}</Text>
              </InteractiveSurface>
            );
          })}
        </View>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  overlay: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: {
    maxWidth: '80%',
    minHeight: dockHeight,
    borderRadius: theme.radius.pill,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.color.chit.dockOutline,
    padding: 3,
  },
  track: { flexDirection: 'row', minHeight: 48 },
  lane: { position: 'absolute', left: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  pill: {
    backgroundColor: theme.color.chit.dockHighlight,
    width: 88,
    maxWidth: '95%',
    height: 46,
    borderRadius: theme.radius.pill,
  },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: theme.font.size.caption, fontFamily: theme.font.family.bold, textAlign: 'center' },
});
