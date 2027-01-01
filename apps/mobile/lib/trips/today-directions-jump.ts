import { getPlaceTypeLabel, type PlaceBackedScheduleItem } from './day-itinerary';
import { orderScheduleItemsByDisplayTime } from './schedule-item-ordering';
import type { TodayNavigateAction } from './today-execution';
import type { TodayNavigationProvider } from './today-navigation';
import type { TravelMode } from './travel-mode';

/** Row for the on-request "다른 장소로 길찾기" sheet. Built from raw itinerary, never from the Today view model. */
export type TodayDirectionsJumpRow = {
  itemId: string;
  orderLabel: string;
  placeName: string;
  helper: string;
  accessibilityLabel: string;
  /** null when exact coordinates are missing; text search could open the wrong place. */
  action: TodayNavigateAction | null;
};

export function buildTodayDirectionsJumpRows({
  scheduleItems,
  provider,
  travelMode,
}: {
  scheduleItems: PlaceBackedScheduleItem[];
  provider: TodayNavigationProvider;
  travelMode: TravelMode;
}): TodayDirectionsJumpRow[] {
  const ordered = orderScheduleItemsByDisplayTime(scheduleItems);
  return ordered
    .map((item, index) => ({ item, order: index + 1 }))
    .filter(({ item }) => item.arrivedAt === null && item.skippedAt === null)
    .map(({ item, order }) => {
      const { name, address, placeType } = item.place;
      const routable = item.place.routablePlace ?? null;
      const exact = routable && Number.isFinite(routable.latitude) && Number.isFinite(routable.longitude);
      return {
        itemId: item.id,
        orderLabel: String(order),
        placeName: name,
        helper: exact ? `${getPlaceTypeLabel(placeType)} · ${address}` : '정확한 위치가 없어 길찾기를 열 수 없어요.',
        accessibilityLabel: exact ? `${name} 길찾기 열기` : `${name}, 길찾기 불가`,
        action: exact
          ? {
              kind: 'navigate' as const,
              label: '길찾기',
              destination: { placeName: name, address, latitude: routable.latitude, longitude: routable.longitude },
              provider,
              travelMode,
            }
          : null,
      };
    });
}
