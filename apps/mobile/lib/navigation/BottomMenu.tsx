import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { BlurView } from 'expo-blur';
import { dockBottom, dockHeight } from './floating-dock-layout';
import * as Haptics from 'expo-haptics';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../design';
import { InteractiveSurface } from '../design/foundation/interactive-surface';
import { markExplicitHomeIntent } from '../trips/home-intent';
import { BOTTOM_MENU_TABS, type BottomMenuTab } from './bottom-menu-tabs';

function DockIcon({ home, ledger, focused }: { home: boolean; ledger: boolean; focused: boolean }) {
  const ink = theme.color.shellHighest,
    fill = focused ? ink : 'none',
    detail = focused ? theme.color.surface : ink;
  return (
    <Svg
      width={24}
      height={24}
      viewBox="0 0 28 28"
      stroke={ink}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
    >
      {ledger ? (
        <>
          <Path fill={fill} d="M6 3h16v22l-4-2-4 2-4-2-4 2z" />
          <Path stroke={detail} d="M10 9h8m-8 5h6" />
        </>
      ) : home ? (
        <>
          <Path
            fill={fill}
            d="M4 13q0-2 2-3.7l5.2-4.6q2.8-2.4 5.6 0L22 9.3q2 1.7 2 4v7q0 3.6-3.5 3.6h-13Q4 23.9 4 20.3z"
          />
          <Path fill="none" stroke={detail} d="M11 23v-5q0-3 3-3t3 3v5" />
        </>
      ) : (
        <>
          <Path fill={fill} d="M4 21c0-5.1 4.8-8.1 10-8.1s10 3 10 8.1c0 2.5-3.7 3.8-10 3.8S4 23.5 4 21z" />
          <Circle cx={14} cy={9} r={5.8} fill={fill} />
          <Path stroke={detail} d="M11.9 8.8h.1m3.9 0h.1" />
        </>
      )}
    </Svg>
  );
}
export function BottomMenu({ selected }: { selected: BottomMenuTab }) {
  const insets = useSafeAreaInsets();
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
  const position = useRef(new Animated.Value(BOTTOM_MENU_TABS.findIndex((t) => t.id === selected))).current,
    pop = useRef(new Animated.Value(1)).current;
  const previous = useRef(selected);
  const pending = useRef<BottomMenuTab | null>(null);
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
    const dest = BOTTOM_MENU_TABS.findIndex((t) => t.id === selected),
      changed = selected !== previous.current;
    previous.current = selected;
    pending.current = null;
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
  }, [selected, reduce, pop, position]);
  return (
    <View pointerEvents="box-none" style={[styles.overlay, { bottom: dockBottom(insets.bottom) }]}>
      <View style={styles.bar}>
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
          {width > 0 && (
            <Animated.View
              accessible={false}
              pointerEvents="none"
              style={[
                styles.lane,
                {
                  width: width / BOTTOM_MENU_TABS.length,
                  transform: [
                    {
                      translateX: position.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0, width / BOTTOM_MENU_TABS.length],
                      }),
                    },
                  ],
                },
              ]}
            >
              <View style={styles.pill} />
            </Animated.View>
          )}
          {BOTTOM_MENU_TABS.map((tab) => {
            const focused = selected === tab.id;
            return (
              <InteractiveSurface
                key={tab.id}
                accessibilityLabel={tab.label}
                accessibilityRole="tab"
                selected={focused}
                style={styles.button}
                onPress={() => {
                  if (focused || pending.current === tab.id) return;
                  pending.current = tab.id;
                  if (Platform.OS === 'ios' || Platform.OS === 'android') void Haptics.selectionAsync().catch(() => {});
                  if (tab.id === 'home') {
                    markExplicitHomeIntent();
                    router.replace('/');
                  } else if (tab.id === 'ledger') router.replace('/settlement-requests');
                  else router.replace('/mypage');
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
                  <DockIcon ledger={tab.id === 'ledger'} home={tab.id === 'home'} focused={focused} />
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
    width: 264,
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
  label: { fontSize: 11, fontWeight: '600' },
});
