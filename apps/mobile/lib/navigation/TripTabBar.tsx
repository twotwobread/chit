import { useState, useCallback } from 'react';
import { TripWalletSheet } from '../trip-ui/TripWalletSheet';
import { TripWalletHandle } from './TripWalletHandle';
import { TabDock } from './TabDock';
import { router, useLocalSearchParams } from 'expo-router';
import { Compass, ListOrdered, ReceiptText, Wallet } from 'lucide-react-native';
import { theme } from '../design';
import { isTripRootTab, tripTabPathWithState } from '../trips/routes';

type TripTabRoute = {
  key: string;
  name: string;
  params?: Readonly<object>;
};

type TabPressEvent = {
  type: 'tabPress';
  target: string;
  canPreventDefault: true;
};

export type TripTabBarProps = {
  state: {
    index: number;
    routes: TripTabRoute[];
  };
  navigation: {
    emit: (event: TabPressEvent) => { defaultPrevented?: boolean };
    navigate: (routeName: string) => void;
  };
};

const ICONS: Record<string, typeof Compass> = {
  expenses: ReceiptText,
  itinerary: ListOrdered,
  settle: Wallet,
  today: Compass,
};

const LABELS: Record<string, string> = {
  expenses: '장부',
  itinerary: '일정',
  settle: '정산',
  today: '오늘',
};

export function TripTabBar({ navigation, state }: TripTabBarProps) {
  const { tripId: tripIdParam } = useLocalSearchParams<{ tripId?: string | string[] }>();
  const tripId = Array.isArray(tripIdParam) ? tripIdParam[0] : tripIdParam;

  const [walletTrip, setWalletTrip] = useState<string | null>(null);
  const openWallet = useCallback(() => {
    if (tripId) setWalletTrip(tripId);
  }, [tripId]);
  return (
    <>
      <TabDock
        accessory={tripId ? <TripWalletHandle onOpen={openWallet} /> : undefined}
        onSwipeUp={tripId ? openWallet : undefined}
        items={state.routes
          .filter((route) => route.name !== 'map')
          .map((route) => ({ id: route.key, label: LABELS[route.name] ?? route.name, route }))}
        selected={state.routes[state.index]?.key}
        renderIcon={({ route }, focused) => {
          const Icon = ICONS[route.name] ?? Compass;
          return <Icon size={24} color={theme.color.shellHighest} strokeWidth={focused ? 2.5 : 2} />;
        }}
        onPress={({ route }, focused) => {
          const event = navigation.emit({ canPreventDefault: true, target: route.key, type: 'tabPress' });
          if (!focused && !event.defaultPrevented) {
            if (tripId && isTripRootTab(route.name)) {
              router.replace(
                tripTabPathWithState(tripId, route.name, route.params as Record<string, unknown> | undefined),
              );
              return;
            }
            navigation.navigate(route.name);
          }
        }}
      />
      {tripId && walletTrip === tripId ? <TripWalletSheet tripId={tripId} onClose={() => setWalletTrip(null)} /> : null}
    </>
  );
}
