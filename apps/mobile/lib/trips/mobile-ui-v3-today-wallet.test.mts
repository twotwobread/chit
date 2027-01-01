import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { buildNextPlaceHeadline, formatTripDayOrdinal } from './today-hero.ts';
import {
  WALLET_CURRENCY_OPTIONS,
  applyWalletKeypadKey,
  buildWalletSourceOptions,
  formatWalletAmountDigits,
  formatWalletAmountPreview,
  resolveWalletCurrencyChange,
  walletCurrencyLabel,
  keypadRows,
  walletKeypadKeys,
} from './wallet-keypad.ts';
import { buildWalletCapture } from './wallet-capture.ts';

const read = (relativePath: string) => readFileSync(new URL(relativePath, import.meta.url), 'utf8');

describe('v3 today hero copy', () => {
  it('picks the Korean copula from the final syllable and falls back for non-Hangul names', () => {
    assert.equal(buildNextPlaceHeadline('테스트 카페'), '다음은 테스트 카페예요');
    assert.equal(buildNextPlaceHeadline('테스트 공원'), '다음은 테스트 공원이에요');
    assert.equal(buildNextPlaceHeadline('  성수 '), '다음은 성수예요');
    assert.equal(buildNextPlaceHeadline('Blue Bottle'), '다음 장소 · Blue Bottle');
    assert.equal(buildNextPlaceHeadline(''), '다음 장소');
  });

  it('names early trip days with Korean ordinals and keeps the numbered label beyond ten', () => {
    assert.equal(formatTripDayOrdinal('1일차'), '첫째 날');
    assert.equal(formatTripDayOrdinal('2일차'), '둘째 날');
    assert.equal(formatTripDayOrdinal('10일차'), '열째 날');
    assert.equal(formatTripDayOrdinal('11일차'), '11일차');
    assert.equal(formatTripDayOrdinal('Day'), 'Day');
  });
});

describe('v3 wallet keypad', () => {
  it('offers every supported currency with the trip default available', () => {
    assert.deepEqual(WALLET_CURRENCY_OPTIONS, [
      'KRW',
      'JPY',
      'USD',
      'EUR',
      'THB',
      'TWD',
      'VND',
      'PHP',
      'SGD',
      'HKD',
      'CNY',
      'GBP',
      'AUD',
      'CAD',
    ]);
  });

  it('uses 00 for zero-decimal currencies and a decimal point otherwise', () => {
    assert.deepEqual(walletKeypadKeys('KRW').slice(9), ['00', '0', 'backspace']);
    assert.deepEqual(walletKeypadKeys('JPY').slice(9), ['00', '0', 'backspace']);
    assert.deepEqual(walletKeypadKeys('USD').slice(9), ['.', '0', 'backspace']);
    assert.equal(walletKeypadKeys('EUR').length, 12);
    assert.deepEqual(
      keypadRows(walletKeypadKeys('KRW')).map((row) => row.length),
      [3, 3, 3, 3],
    );
    assert.deepEqual(keypadRows(walletKeypadKeys('KRW'))[3], ['00', '0', 'backspace']);
  });

  it('builds amounts without leading zeros, extra decimals or overflow', () => {
    const type = (keys: string[], currency: 'KRW' | 'USD') =>
      keys.reduce((amount, key) => applyWalletKeypadKey(amount, key, currency), '');
    assert.equal(type(['1', '2', '00'], 'KRW'), '1200');
    assert.equal(type(['00', '0', '5'], 'KRW'), '5');
    assert.equal(type(['1', '.', '5'], 'KRW'), '15');
    assert.equal(type(['.', '5'], 'USD'), '0.5');
    assert.equal(type(['4', '.', '9', '9', '9', '.'], 'USD'), '4.99');
    assert.equal(type(['1', '2', 'backspace'], 'KRW'), '1');
    assert.equal(type(['backspace'], 'KRW'), '');
    assert.equal(type(Array(20).fill('9'), 'KRW'), '9'.repeat(12));
  });

  it('previews the typed amount in the selected currency without conversion', () => {
    assert.equal(formatWalletAmountPreview('1200', 'KRW'), '1,200원');
    assert.equal(formatWalletAmountPreview('', 'KRW'), '0원');
    assert.equal(formatWalletAmountPreview('850', 'JPY'), '850엔');
    assert.equal(formatWalletAmountPreview('1234.5', 'EUR'), '€1,234.5');
    assert.equal(formatWalletAmountPreview('4.', 'USD'), '$4.');
    assert.equal(formatWalletAmountPreview('', 'USD'), '$0');
  });

  it('shows grouped digits beside a currency select labelled with its unit (mock 05)', () => {
    assert.equal(formatWalletAmountDigits('1200'), '1,200');
    assert.equal(formatWalletAmountDigits(''), '0');
    assert.equal(formatWalletAmountDigits('1234.5'), '1,234.5');
    assert.deepEqual(
      WALLET_CURRENCY_OPTIONS.map((currency) => walletCurrencyLabel(currency)),
      [
        'KRW 원',
        'JPY 엔',
        'USD $',
        'EUR €',
        'THB 태국 바트',
        'TWD 대만 달러',
        'VND 베트남 동',
        'PHP 필리핀 페소',
        'SGD 싱가포르 달러',
        'HKD 홍콩 달러',
        'CNY 중국 위안',
        'GBP 영국 파운드',
        'AUD 호주 달러',
        'CAD 캐나다 달러',
      ],
    );
  });

  it('keeps the previous currency and amount when a fractional amount cannot switch to KRW/JPY', () => {
    const blocked = resolveWalletCurrencyChange('4.99', 'USD', 'KRW');
    assert.equal(blocked.ok, false);
    assert.ok(
      !blocked.ok && /USD/.test(blocked.message) && /KRW/.test(blocked.message) && /소수/.test(blocked.message),
    );
    assert.equal(resolveWalletCurrencyChange('4.5', 'EUR', 'JPY').ok, false);
  });

  it('turns whole decimal amounts into integers and leaves other switches untouched', () => {
    assert.deepEqual(resolveWalletCurrencyChange('4.00', 'USD', 'KRW'), { ok: true, amount: '4' });
    assert.deepEqual(resolveWalletCurrencyChange('12.', 'USD', 'JPY'), { ok: true, amount: '12' });
    assert.deepEqual(resolveWalletCurrencyChange('0.0', 'USD', 'KRW'), { ok: true, amount: '' });
    assert.deepEqual(resolveWalletCurrencyChange('1200', 'KRW', 'USD'), { ok: true, amount: '1200' });
    assert.deepEqual(resolveWalletCurrencyChange('4.99', 'USD', 'EUR'), { ok: true, amount: '4.99' });
  });

  it('describes each wallet source with its settlement impact', () => {
    assert.deepEqual(
      buildWalletSourceOptions().map((option) => [option.kind, option.title, option.helper]),
      [
        ['regular', '내 돈', '개인 지출로만 남겨요.'],
        ['public_fund', '공금', '함께 모은 돈에서 써요.'],
      ],
    );
  });
});

describe('v3 wallet capture currency', () => {
  const base = {
    kind: 'regular' as const,
    amount: '1200',
    currency: 'KRW' as const,
    date: '2026-12-31',
    dayId: 'day1',
    itemId: 'visit1',
    payer: 'me',
    participants: ['me', 'other'],
  };

  it('records the selected currency only on this expense and keeps settlement exclusion', () => {
    const result = buildWalletCapture({ ...base, amount: '4.99', currency: 'USD' });
    assert.ok(result.ok);
    assert.equal(result.request.currency, 'USD');
    assert.equal(result.request.amountMinor, 499);
    assert.equal(result.request.includeInSettlement, false);
    assert.deepEqual(result.request.participantIds, ['me']);
  });

  it('rejects decimals for zero-decimal currencies with a currency-specific message', () => {
    const result = buildWalletCapture({ ...base, amount: '4.99', currency: 'KRW' });
    assert.equal(result.ok, false);
    assert.ok(!result.ok && /소수/.test(result.message));
    assert.ok(!result.ok && /KRW/.test(result.message));
  });
});

describe('v3 today and wallet surfaces', () => {
  const today = read('../../app/trips/[tripId]/(tabs)/today.tsx');
  const hero = read('../trip-ui/NextPlaceHeroCard.tsx');
  const sheet = read('../trip-ui/TripWalletSheet.tsx');
  const capture = read('../trip-ui/TripWalletCapture.tsx');

  it('groups next place, arrival and skip, and explains missing directions below the hero', () => {
    assert.match(hero, /buildNextPlaceHeadline\(place\.name\)/);
    assert.match(hero, /도착했어요/);
    assert.match(hero, /이번 장소 건너뛰기/);
    assert.match(hero, /정확한 위치가 없어 길찾기를 사용할 수 없어요\./);
    assert.match(hero, /navigationAvailable \?/);
    assert.match(hero, /routeChip \?\? ROUTE_FALLBACK_COPY/);
    // Parity: Jua title via the shared V3Title, flat V3Card sections, 80dp hero tile, check icon on the button.
    assert.match(hero, /<V3Title>\{headline\}<\/V3Title>/);
    assert.match(hero, /<V3Hero tone="coral">/);
    assert.match(hero, /<V3Button[\s\S]*?icon=\{<Check /);
    assert.equal(hero.match(/<V3Card>/g)?.length, 2);
  });

  it('uses plain text for skip (no pill) and no dividers, borders or hero shadows', () => {
    assert.match(hero, /<V3TextAction[\s\S]*?label="이번 장소 건너뛰기　›"/);
    assert.doesNotMatch(hero, /\b(InlineAction|HeroCard|HeroActions|PrimaryButton|SecondaryButton)\b/);
    assert.doesNotMatch(hero, /borderWidth|borderTopWidth|shadow/);
  });

  it('shows recent visit and lodging rows with an assign action when lodging is missing', () => {
    assert.match(hero, /최근 도착/);
    assert.match(hero, /방문 완료/);
    assert.match(hero, /오늘의 숙소/);
    assert.match(hero, /아직 정하지 않았어요/);
    assert.match(hero, /지정하기/);
    assert.match(today, /onAssign: \(\) => onAction\(viewModel\.primaryAction\)/);
    assert.match(today, /formatKoreanDateLabel/);
  });

  it('wallet sheet asks which money was used with two rows and a close action', () => {
    assert.match(sheet, /어떤 돈으로 썼나요\?/);
    assert.match(sheet, /buildWalletSourceOptions\(\)/);
    // Parity: plain sheet (no close X, no bordered option card), 78dp rows, plain close button.
    assert.match(sheet, /<V3Title>어떤 돈으로 썼나요\?<\/V3Title>/);
    assert.match(sheet, /showCloseButton=\{false\}/);
    assert.match(sheet, /<V3SheetRow/);
    assert.match(sheet, /tone="plain"/);
    assert.doesNotMatch(sheet, /borderWidth|V3ListRow|SecondaryButton/);
    assert.match(sheet, /마감된 장부는 수정할 수 없어요\./);
    assert.match(sheet, /오늘은 이 여행의 일정에 포함되지 않아요\./);
    assert.match(sheet, /label="닫기"/);
  });

  it('wallet capture uses a currency keypad with a dropdown next to the amount', () => {
    assert.match(capture, /heading: \{ gap: V3_SECTION_GAP, marginBottom: V3_SECTION_GAP \}/);
    assert.match(capture, /keyText: \{[^}]*fontFamily: theme.font.family.regular/);
    assert.match(capture, /얼마를 썼나요\?/);
    assert.match(capture, /keypadRows\(walletKeypadKeys\(currency\)\)/);
    assert.match(capture, /style=\{styles\.keyRow\}/);
    assert.match(capture, /keyRow: \{ flexDirection: 'row', gap: 5 \}/);
    assert.match(capture, /key: \{[^}]*flex: 1/);
    assert.doesNotMatch(capture, /flexWrap|width: '32/);
    assert.match(capture, /applyWalletKeypadKey/);
    assert.match(capture, /resolveWalletCurrencyChange\(amount, currency, option\)/);
    assert.match(capture, /if \(!change\.ok\) \{\s*setError\(change\.message\)/);
    assert.match(capture, /useState<SupportedCurrency>\(detail\?\.trip\.defaultCurrency \?\? 'KRW'\)/);
    assert.match(capture, /accessibilityLabel=\{`지출 통화 \$\{currency\}`\}/);
    assert.match(capture, /date: receipt\?\.date \?\? day\.date/);
    // The settlement exclusion stays announced on the record action; the visible note is the mock's.
    assert.match(capture, /accessibilityHint="함께 정산할 금액에는 포함되지 않아요\."/);
    assert.match(capture, /이번 지출에만 적용 · 자동 환산 안 함/);
    assert.match(capture, /기록하기/);
    assert.match(capture, /저장 여부를 확인할 수 없어요/);
    assert.doesNotMatch(capture, /<TextInputField/);
  });

  it('hero group claims full width so the arrival button cannot overflow the card', () => {
    assert.match(hero, /stack: \{[^}]*width: '100%'/);
    assert.match(hero, /alignItems: 'stretch'/);
  });

  it('wallet capture matches mock 05: digits + unit select, underline, white keypad, pinned footer', () => {
    assert.match(capture, /formatWalletAmountDigits\(amount\)/);
    assert.match(capture, /walletCurrencyLabel\(currency\)/);
    assert.match(capture, /borderBottomColor: itineraryWalletColors\.amountUnderline/);
    assert.match(capture, /<V3Footer bottomInset=\{insets\.bottom\}>/);
    assert.match(capture, /keys: \{[^}]*borderRadius: 24/);
    assert.doesNotMatch(capture, /<TripScreen contentContainerStyle|SecondaryButton|PrimaryButton/);
    assert.match(capture, /adjustsFontSizeToFit[\s\S]*?numberOfLines=\{1\}/);
    assert.match(capture, /amount: \{[^}]*flex: 1/);
    assert.match(capture, /currencyButton: \{[^}]*flexShrink: 0/);
  });

  it('v3 target components never use raw hex colours', () => {
    for (const source of [hero, sheet, capture, today]) {
      assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/);
    }
  });

  it('display face is never combined with a font weight on v3 targets', () => {
    for (const source of [hero, sheet, capture]) {
      for (const block of source.match(/\{[^{}]*fontFamily: theme\.font\.family\.display[^{}]*\}/g) ?? []) {
        assert.doesNotMatch(block, /fontWeight/);
      }
    }
  });
});
