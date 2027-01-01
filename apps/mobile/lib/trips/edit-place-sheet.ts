import type { DayItineraryEditFormErrors, DayItineraryEditFormValues } from './day-itinerary-edit';
import { manualPlaceTypeOptions } from './manual-place';

export type EditPlaceSheetSection = 'placeType' | 'time' | 'memo';

export type EditPlaceSheetRow = {
  key: EditPlaceSheetSection;
  label: string;
  value: string;
  placeholder: boolean;
  tone: 'gold' | 'blue' | 'mint';
};

const MEMO_PREVIEW_LENGTH = 14;

export function buildEditPlaceSheetRows(values: DayItineraryEditFormValues): EditPlaceSheetRow[] {
  const typeLabel = manualPlaceTypeOptions.find((option) => option.value === values.placeType)?.label;
  const start = values.startTime.trim();
  const end = values.endTime.trim();
  const memo = values.memo.trim().replace(/\s+/g, ' ');
  return [
    { key: 'placeType', label: '장소 유형', value: typeLabel ?? '선택', placeholder: !typeLabel, tone: 'gold' },
    {
      key: 'time',
      label: '방문 시간',
      value: start ? (end ? `${start} – ${end}` : start) : '미정',
      placeholder: !start,
      tone: 'blue',
    },
    {
      key: 'memo',
      label: '메모',
      value: memo ? (memo.length > MEMO_PREVIEW_LENGTH ? `${memo.slice(0, MEMO_PREVIEW_LENGTH)}…` : memo) : '추가하기',
      placeholder: !memo,
      tone: 'mint',
    },
  ];
}

/** A field error always reveals its own section; otherwise the user's open section stays open. */
export function resolveEditPlaceSheetSection(
  current: EditPlaceSheetSection | null,
  errors: DayItineraryEditFormErrors,
): EditPlaceSheetSection | null {
  if (errors.placeType) return 'placeType';
  if (errors.startTime || errors.endTime) return 'time';
  if (errors.memo) return 'memo';
  return current;
}
