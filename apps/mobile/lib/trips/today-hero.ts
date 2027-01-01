const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const ORDINALS = ['첫째', '둘째', '셋째', '넷째', '다섯째', '여섯째', '일곱째', '여덟째', '아홉째', '열째'] as const;

/** `테스트 카페` → `다음은 테스트 카페예요`; batchim picks `이에요`. Non-Hangul endings avoid a wrong particle. */
export function buildNextPlaceHeadline(placeName: string): string {
  const name = placeName.trim();
  if (!name) {
    return '다음 장소';
  }
  const code = name.charCodeAt(name.length - 1);
  if (code < HANGUL_START || code > HANGUL_END) {
    return `다음 장소 · ${name}`;
  }
  const hasFinalConsonant = (code - HANGUL_START) % 28 !== 0;
  return `다음은 ${name}${hasFinalConsonant ? '이에요' : '예요'}`;
}

/** `1일차` → `첫째 날` for the first ten days; other labels are returned unchanged. */
export function formatTripDayOrdinal(dayLabel: string): string {
  const match = /^(\d+)일차$/.exec(dayLabel.trim());
  const ordinal = match ? ORDINALS[Number(match[1]) - 1] : undefined;
  return ordinal ? `${ordinal} 날` : dayLabel;
}
