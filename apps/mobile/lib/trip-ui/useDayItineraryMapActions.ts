import { useCallback, useState } from 'react';
import { Linking, Platform } from 'react-native';
import * as Clipboard from 'expo-clipboard';

import {
  buildDayItineraryMapRowActions,
  dayItineraryMapActionFailureState,
  dayItineraryMapActionSuccessState,
  type DayItineraryMapActionFeedback,
  type DayItineraryMapActionInput,
} from '../trips/day-itinerary-map-actions';
import { openTodayNavigationDestination, type TodayNavigationDestination } from '../trips/today-navigation';
import type { TravelMode } from '../trips/travel-mode';
import type { MapProvider } from '../trips/map-provider';

type UseDayItineraryMapActionsOptions = {
  discardReorder: () => void;
  mapProvider?: MapProvider;
};

export function useDayItineraryMapActions({
  discardReorder,
  mapProvider = 'googleMaps',
}: UseDayItineraryMapActionsOptions) {
  const [mapActionFeedback, setMapActionFeedback] = useState<DayItineraryMapActionFeedback | null>(null);

  const clearMapActionFeedback = useCallback(() => {
    setMapActionFeedback(null);
  }, []);

  const openDirections = useCallback(
    async (item: TodayNavigationDestination, travelMode?: TravelMode) => {
      clearMapActionFeedback();
      const result = await openTodayNavigationDestination({
        destination: item,
        launcher: Linking,
        platform: Platform.OS,
        provider: mapProvider,
        travelMode,
      });
      if (result.status === 'failed') setMapActionFeedback({ kind: 'error', message: result.message });
    },
    [clearMapActionFeedback, mapProvider],
  );

  const copyPlaceAddress = useCallback(
    async (item: DayItineraryMapActionInput) => {
      discardReorder();
      const actions = buildDayItineraryMapRowActions(item, mapProvider);
      if (actions.copy.disabled || !actions.copy.address) {
        return;
      }

      clearMapActionFeedback();
      try {
        await Clipboard.setStringAsync(actions.copy.address);
        setMapActionFeedback(dayItineraryMapActionSuccessState('copy'));
      } catch {
        setMapActionFeedback(dayItineraryMapActionFailureState('copy'));
      }
    },
    [clearMapActionFeedback, discardReorder, mapProvider],
  );

  return {
    clearMapActionFeedback,
    copyPlaceAddress,
    mapActionFeedback,
    openDirections,
  };
}
