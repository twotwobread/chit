import { SharedDestinationReceiver } from '../lib/trip-ui/SharedDestinationReceiver';
import type { ComponentType } from 'react';
import { BottomMenu } from '../lib/navigation/BottomMenu';
import { Stack, usePathname } from 'expo-router';
import { isRunningInExpoGo } from 'expo';
import { Platform, View, type ViewProps } from 'react-native';

import { useDesignFonts } from '../lib/design';
import { buildRootStackScreenOptions } from '../lib/navigation/root-stack-options';
import { useNotificationResponseRouting } from '../lib/notifications/runtime';
import { KeyboardControllerProvider } from '../lib/trip-ui/KeyboardControllerProvider';

type GestureHandlerModule = {
  GestureHandlerRootView?: ComponentType<ViewProps>;
};

function resolveGestureHandlerRootView(): ComponentType<ViewProps> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- RNGH can throw during native initialization in Expo Go, so keep it optional.
    const gestureHandler = require('react-native-gesture-handler') as GestureHandlerModule;
    return gestureHandler.GestureHandlerRootView ?? View;
  } catch {
    return View;
  }
}

const AppRootView = resolveGestureHandlerRootView();
const rootStackScreenOptions = buildRootStackScreenOptions(Platform.OS, isRunningInExpoGo());

export default function RootLayout() {
  useNotificationResponseRouting();
  const path = usePathname();
  const [fontsLoaded, fontError] = useDesignFonts();

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <AppRootView style={{ flex: 1 }}>
      <KeyboardControllerProvider>
        <View style={{ flex: 1 }}>
          <Stack screenOptions={rootStackScreenOptions} />
          <SharedDestinationReceiver />
        </View>
        {['/', '/settlement-requests', '/mypage'].includes(path) ? (
          <BottomMenu selected={path === '/' ? 'home' : path === '/mypage' ? 'my' : 'ledger'} />
        ) : null}
      </KeyboardControllerProvider>
    </AppRootView>
  );
}
