const WEEKDAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'] as const;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;

type DateParts = { year: number; month: number; day: number; weekday: number };

function parseLocalDate(value: string): DateParts | null {
  const match = DATE_PATTERN.exec(value.trim());
  if (!match) {
    return null;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day, weekday: date.getUTCDay() };
}

/** `2026-12-31` → `12월 31일 목요일`. Invalid input is returned untouched so no wrong weekday is shown. */
export function formatKoreanDateLabel(value: string): string {
  const parts = parseLocalDate(value);
  if (!parts) {
    return value;
  }
  return `${parts.month}월 ${parts.day}일 ${WEEKDAYS[parts.weekday]}`;
}

/** `15:00` → `오후 3시`, `09:30` → `오전 9시 30분`. Returns null when there is no valid time. */
export function formatKoreanTimeLabel(value: string | null | undefined): string | null {
  const match = value ? TIME_PATTERN.exec(value.trim()) : null;
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const period = hour < 12 ? '오전' : '오후';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return minute === 0 ? `${period} ${displayHour}시` : `${period} ${displayHour}시 ${minute}분`;
}

/** `2026-12-03`..`2026-12-08` → `2026.12.03 — 12.08`; cross-year ranges keep both years. */
export function formatKoreanDotDateRange(startDate: string, endDate: string): string {
  const start = startDate.split('-').join('.');
  if (!endDate || endDate === startDate) {
    return start;
  }
  const sameYear = startDate.slice(0, 4) === endDate.slice(0, 4);
  const end = sameYear ? endDate.slice(5).split('-').join('.') : endDate.split('-').join('.');
  return `${start} — ${end}`;
}
