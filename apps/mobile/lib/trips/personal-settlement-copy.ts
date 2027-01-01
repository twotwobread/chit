import { unpackCalculation } from './calculation';
import { lodgingOccupants, lodgingPreview } from './lodging';
import { formatAmountInput } from './quick-expense';
import type { DayExpenseListItem, GetTripSettlementResponse } from '@i-um/api-contract';

import { formatMoney } from './currencies';

export type PersonalSettlementCopy = {
  /** Stable server participant id; used only for selection, never rendered into the message. */
  participantId: string;
  /** Display label, disambiguated when several participants share a name. */
  label: string;
  /** Exact text that is previewed and copied. */
  message: string;
  detailMessage?: string;
};

export type PersonalSettlementCopyViewModel = {
  participants: PersonalSettlementCopy[];
};

type PersonalLine = { counterpartId: string; amountLabel: string };

const fallbackName = '참여자';

/**
 * Builds one copyable message per participant from the server's suggested transfers.
 * Each message only contains transfers that involve that participant: direction, counterpart
 * name, amount and currency. Ids, links and raw payload fields never reach the text.
 */
export function buildPersonalSettlementCopyViewModel(
  settlement: GetTripSettlementResponse,
  tripName: string,
  expenses: DayExpenseListItem[] = [],
): PersonalSettlementCopyViewModel {
  const names = new Map<string, string>();
  const remember = (participantId: string, displayName: string) => {
    if (!names.has(participantId)) names.set(participantId, displayName.trim() || fallbackName);
  };
  for (const summary of settlement.currencySummaries) {
    for (const { participant } of summary.balances)
      if (participant.participantId) remember(participant.participantId, participant.displayName);
  }

  const sends = new Map<string, PersonalLine[]>();
  const receives = new Map<string, PersonalLine[]>();
  const push = (target: Map<string, PersonalLine[]>, id: string, line: PersonalLine) => {
    target.set(id, [...(target.get(id) ?? []), line]);
  };
  for (const summary of settlement.currencySummaries) {
    for (const transfer of summary.suggestedTransfers) {
      const fromId = transfer.fromParticipant.participantId;
      const toId = transfer.toParticipant.participantId;
      if (!fromId || !toId) return { participants: [] };
      if (fromId === toId || !(transfer.amountMinor > 0)) continue;
      remember(fromId, transfer.fromParticipant.displayName);
      remember(toId, transfer.toParticipant.displayName);
      const amountLabel = formatMoney(transfer.amountMinor, summary.currency);
      push(sends, fromId, { counterpartId: toId, amountLabel });
      push(receives, toId, { counterpartId: fromId, amountLabel });
    }
  }

  const nightsByPerson = new Map<string, string[]>();
  for (const expense of expenses) {
    if (!expense.includeInSettlement || !expense.calculation) continue;
    const lodging = unpackCalculation(expense.calculation, expense)?.lodging;
    if (!lodging) continue;
    const currency = expense.currency;
    const preview = lodgingPreview(
      lodging,
      currency,
      formatAmountInput(expense.amountMinor, currency),
      lodgingOccupants(lodging),
    );
    if (!preview.ok) continue;
    for (const { date, shares } of preview.lines)
      for (const share of shares) {
        const lines = nightsByPerson.get(share.participantId) ?? [];
        lines.push('· ' + date + ' 숙박 부담 ' + formatMoney(share.amountMinor, currency) + ' (원결제 기준)');
        nightsByPerson.set(share.participantId, lines);
      }
    const refunded = new Map<string, number>();
    for (const refund of expense.refunds ?? []) {
      for (const allocation of refund.allocations) {
        refunded.set(allocation.participantId, (refunded.get(allocation.participantId) ?? 0) + allocation.amountMinor);
      }
    }
    for (const [id, minor] of refunded) {
      nightsByPerson.get(id)?.push('· 숙박 부담에서 차감한 환불 ' + formatMoney(minor, currency));
    }
  }
  const labels = disambiguate(names);
  const title = `[칫] ${tripName.trim() || '여행'} 정산 안내`;
  const participants = [...labels.entries()].flatMap(([participantId, label]): PersonalSettlementCopy[] => {
    const sending = sends.get(participantId) ?? [];
    const receiving = receives.get(participantId) ?? [];
    if (sending.length === 0 && receiving.length === 0) return [];
    const lines = [title, `${label}님 정산 내역이에요.`];
    if (sending.length > 0) {
      lines.push('보낼 돈', ...sending.map((line) => `· ${labels.get(line.counterpartId)}님께 ${line.amountLabel}`));
    }
    if (receiving.length > 0) {
      lines.push(
        '받을 돈',
        ...receiving.map((line) => `· ${labels.get(line.counterpartId)}님에게서 ${line.amountLabel}`),
      );
    }
    lines.push(sending.length > 0 ? '확인 후 송금 부탁드려요.' : '송금을 받으면 확인해 주세요.');
    const basis = personalBasis(settlement, participantId);
    if (basis.length) basis.push(...(nightsByPerson.get(participantId) ?? []));
    return [
      {
        participantId,
        label,
        ...(basis.length
          ? { detailMessage: [...lines.slice(0, -1), '계산 근거', ...basis, lines[lines.length - 1]].join('\n') }
          : {}),
        message: lines.join('\n'),
      },
    ];
  });
  return { participants };
}

export function findPersonalSettlementCopy(
  viewModel: PersonalSettlementCopyViewModel,
  participantId: string | null,
): PersonalSettlementCopy | null {
  if (!participantId) return null;
  return viewModel.participants.find((participant) => participant.participantId === participantId) ?? null;
}

/** Same names get a stable ordinal suffix in first-seen order so people stay distinguishable. */
function disambiguate(names: Map<string, string>): Map<string, string> {
  const totals = new Map<string, number>();
  for (const name of names.values()) totals.set(name, (totals.get(name) ?? 0) + 1);
  const seen = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const [id, name] of names) {
    if ((totals.get(name) ?? 0) < 2) {
      labels.set(id, name);
      continue;
    }
    const ordinal = (seen.get(name) ?? 0) + 1;
    seen.set(name, ordinal);
    labels.set(id, `${name} (${ordinal})`);
  }
  return labels;
}

function personalBasis(settlement: GetTripSettlementResponse, id: string): string[] {
  const result: string[] = [];
  for (const { currency, balances, suggestedTransfers } of settlement.currencySummaries) {
    const related = suggestedTransfers.filter(
      (t) => t.fromParticipant.participantId === id || t.toParticipant.participantId === id,
    );
    if (!related.length) continue;
    const own = balances.filter((b) => b.participant.participantId === id);
    if (own.length !== 1) return [];
    const { paidMinor, shareMinor, netMinor } = own[0];
    const incoming = related.reduce(
      (sum, t) => sum + (t.toParticipant.participantId === id ? 1 : -1) * t.amountMinor,
      0,
    );
    if (
      ![paidMinor, shareMinor, netMinor].every(Number.isSafeInteger) ||
      shareMinor < 0 ||
      paidMinor - shareMinor !== netMinor ||
      incoming !== netMinor
    )
      return [];
    const share = formatMoney(shareMinor, currency);
    if (paidMinor < 0) {
      const excessRefund = formatMoney(-paidMinor, currency);
      result.push(
        `· 부담액 ${share} + 결제액보다 더 돌려받은 금액 ${excessRefund} = 보낼 돈 ${formatMoney(-netMinor, currency)}`,
      );
    } else {
      result.push(`· 부담액 ${share} · 결제액 ${formatMoney(paidMinor, currency)}`);
    }
  }
  return result;
}
