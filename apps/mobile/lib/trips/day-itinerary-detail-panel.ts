import type { DayItineraryRowViewModel } from './day-itinerary';

export type DayItineraryDetailPanelViewModel = {
  title: string;
  categoryLabel: string;
  address?: string;
  detailLabel?: string;
  memo?: string;
  actions: {
    copyAddress?: {
      label: '주소 복사';
      accessibilityLabel: string;
      disabled: boolean;
      disabledHelper?: string;
    };
    edit: {
      label: '수정';
      accessibilityLabel: string;
    };
    openMap: {
      label: 'Google 지도에서 장소 보기' | 'Google 지도에서 검색';
      url: string;
      accessibilityLabel: string;
    };
  };
  excludedActions: ['delete', 'lodging'];
};

const excludedActions: DayItineraryDetailPanelViewModel['excludedActions'] = ['delete', 'lodging'];

export function buildDayItineraryDetailPanel(item: DayItineraryRowViewModel): DayItineraryDetailPanelViewModel {
  const address = normalizeOptionalText(item.address);
  const detailLabel = normalizeOptionalText(item.timeLabel);
  const memo = normalizeOptionalText(item.placeMemo);
  const googleId = item.googlePlaceId?.trim();
  const mapLabel = googleId ? 'Google 지도에서 장소 보기' : 'Google 지도에서 검색';
  const query = encodeURIComponent([item.placeName, address].filter(Boolean).join(' '));

  return {
    title: item.placeName,
    categoryLabel: item.placeTypeLabel,
    address,
    detailLabel,
    ...(memo ? { memo } : {}),
    actions: {
      copyAddress: address
        ? {
            label: '주소 복사',
            accessibilityLabel: `${item.placeName} 주소 복사`,
            disabled: false,
            disabledHelper: undefined,
          }
        : undefined,
      edit: {
        label: '수정',
        accessibilityLabel: `${item.placeName} 수정`,
      },
      openMap: {
        label: mapLabel,
        accessibilityLabel: `${item.placeName} ${mapLabel}, 리뷰와 사진 확인`,
        url: `https://www.google.com/maps/search/?api=1&query=${query}${googleId ? `&query_place_id=${encodeURIComponent(googleId)}` : ''}`,
      },
    },
    excludedActions,
  };
}

export function buildDayItineraryDetailMapPlace(item: DayItineraryRowViewModel) {
  const { latitude, longitude } = item;
  if (
    latitude == null ||
    longitude == null ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return null;
  }
  return {
    id: item.id,
    order: Number(item.orderLabel),
    type: item.placeType,
    name: item.placeName,
    latitude,
    longitude,
  };
}

function normalizeOptionalText(value: string | null | undefined): string | undefined {
  const normalized = value?.trim() ?? '';
  return normalized || undefined;
}
