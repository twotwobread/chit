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
    openMap?: {
      label: '외부 지도 열기';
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
        label: '외부 지도 열기',
        accessibilityLabel: `${item.placeName} 외부 지도 열기`,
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
