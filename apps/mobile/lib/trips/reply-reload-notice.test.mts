import assert from 'node:assert/strict';
import test from 'node:test';
import { replyReloadNotice } from './reply-reload-notice';

const reminder = '다시 제출하기 전에 보관된 내 품목·사유와 첨부를 확인해 주세요.';

test('금액 변경 충돌을 다시 불러오면 직전 금액과 최신 금액을 각 통화로 표시한다', () => {
  assert.equal(
    replyReloadNotice({ currency: 'USD', amountMinor: 1200 }, { currency: 'JPY', amountMinor: 1200 }),
    `이전 금액 $12.00, 최신 금액 1,200엔. ${reminder}`,
  );
});

test('답장만 바뀐 경우 금액이 같다는 안내와 초안 확인 요청을 표시한다', () => {
  const amount = { currency: 'EUR', amountMinor: 25 } as const;
  assert.equal(replyReloadNotice(amount, amount), `지출 금액은 €0.25 그대로예요. ${reminder}`);
});
