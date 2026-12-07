import { useMemo } from 'react';
import { PanResponder } from 'react-native';
import { isWalletSwipe } from '../trips/trip-wallet';

export function useWalletSwipe(onOpen?: () => void) {
  return useMemo(
    () =>
      onOpen
        ? PanResponder.create({
            onMoveShouldSetPanResponderCapture: (_, g) => g.dy < -8 && -g.dy > Math.abs(g.dx) * 1.3,
            onPanResponderRelease: (_, g) => {
              if (isWalletSwipe(g.dx, g.dy)) onOpen();
            },
          }).panHandlers
        : {},
    [onOpen],
  );
}
