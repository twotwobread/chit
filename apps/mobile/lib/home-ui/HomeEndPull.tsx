import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, PanResponder, View } from 'react-native';
import { theme } from '../design';
import { endPullOffset, isEndPull } from './end-pull';

// The home fits a single viewport. Move only its panels and never accumulate a
// scroll offset. Horizontal movements remain with the native snapping album.
export function HomeEndPull({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const y = useRef(new Animated.Value(0)).current;
  const [reduce, setReduce] = useState(true);
  const height = useRef(0);
  useEffect(() => {
    let alive = true;
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) setReduce(v);
      })
      .catch(() => {});
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  useEffect(() => {
    if (reduce || !enabled) {
      y.stopAnimation();
      y.setValue(0);
    }
    return () => y.stopAnimation();
  }, [reduce, enabled, y]);
  const pan = useMemo(() => {
    const release = () =>
      Animated.spring(y, {
        toValue: 0,
        damping: 20,
        stiffness: 215,
        mass: 0.8,
        overshootClamping: true,
        useNativeDriver: true,
      }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        enabled && !reduce && g.numberActiveTouches === 1 && isEndPull(g.dx, g.dy),
      onPanResponderGrant: () => y.stopAnimation(),
      onPanResponderMove: (_, g) => y.setValue(endPullOffset(g.dy, height.current)),
      onPanResponderRelease: release,
      onPanResponderTerminate: release,
    });
  }, [enabled, reduce, y]);
  return (
    <View
      style={{ flex: 1, overflow: 'hidden', marginHorizontal: -theme.space[5] }}
      onLayout={(e) => {
        height.current = e.nativeEvent.layout.height;
      }}
      {...(enabled && !reduce ? pan.panHandlers : {})}
    >
      <Animated.View style={{ flex: 1, paddingHorizontal: theme.space[5], transform: [{ translateY: y }] }}>
        {children}
      </Animated.View>
    </View>
  );
}
