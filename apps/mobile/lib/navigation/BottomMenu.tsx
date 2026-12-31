import { useEffect, useRef } from 'react';
import { TabDock } from './TabDock';
import { router } from 'expo-router';
import Svg, { Circle, Path } from 'react-native-svg';
import { theme } from '../design';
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
  const pending = useRef<BottomMenuTab | null>(null);
  useEffect(() => {
    pending.current = null;
  }, [selected]);
  return (
    <TabDock
      overlay
      items={BOTTOM_MENU_TABS}
      selected={selected}
      renderIcon={(tab, focused) => (
        <DockIcon ledger={tab.id === 'ledger'} home={tab.id === 'home'} focused={focused} />
      )}
      onPress={(tab, focused) => {
        if (focused || pending.current === tab.id) return;
        pending.current = tab.id;
        if (tab.id === 'home') {
          markExplicitHomeIntent();
          router.replace('/');
        } else if (tab.id === 'ledger') router.replace('/settlement-requests');
        else router.replace('/mypage');
      }}
    />
  );
}
