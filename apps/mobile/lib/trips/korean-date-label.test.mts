import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatKoreanDateLabel, formatKoreanDotDateRange, formatKoreanTimeLabel } from './korean-date-label';

describe('korean date labels for v3 secondary screens', () => {
  it('formats a local date as month, day and weekday', () => {
    assert.equal(formatKoreanDateLabel('2026-12-31'), '12월 31일 목요일');
    assert.equal(formatKoreanDateLabel('2027-01-03'), '1월 3일 일요일');
  });

  it('returns the raw value instead of a wrong weekday for invalid dates', () => {
    assert.equal(formatKoreanDateLabel('2026-02-30'), '2026-02-30');
    assert.equal(formatKoreanDateLabel(''), '');
  });

  it('formats 24h times as 오전/오후 labels and omits zero minutes', () => {
    assert.equal(formatKoreanTimeLabel('15:00'), '오후 3시');
    assert.equal(formatKoreanTimeLabel('09:30'), '오전 9시 30분');
    assert.equal(formatKoreanTimeLabel('00:00'), '오전 12시');
    assert.equal(formatKoreanTimeLabel('12:05'), '오후 12시 5분');
    assert.equal(formatKoreanTimeLabel('15:00:00'), '오후 3시');
    assert.equal(formatKoreanTimeLabel(null), null);
    assert.equal(formatKoreanTimeLabel('25:00'), null);
  });

  it('formats dotted date ranges with an em dash', () => {
    assert.equal(formatKoreanDotDateRange('2026-12-31', '2027-01-01'), '2026.12.31 — 2027.01.01');
    assert.equal(formatKoreanDotDateRange('2026-12-03', '2026-12-08'), '2026.12.03 — 12.08');
    assert.equal(formatKoreanDotDateRange('2026-12-03', '2026-12-03'), '2026.12.03');
  });
});
