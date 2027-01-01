import { fundReview, type FundSnapshot } from './fund-review';
import { unpackCalculation, reasons } from './calculation';
import type { DayExpenseListItem, GetTripSettlementResponse, SupportedCurrency } from '@i-um/api-contract';
import { isZeroDecimalCurrency } from './currencies';
import { formatAmountInput, parseAmountMinor } from './quick-expense';

function xml(value: string) {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
function value(minor: number, currency: SupportedCurrency) {
  if (!Number.isSafeInteger(minor) || Math.abs(minor) > 999999999999999) throw new Error('Unsafe spreadsheet amount');
  return { text: formatAmountInput(minor, currency), style: isZeroDecimalCurrency(currency) ? 'Whole' : 'Decimal' };
}
type Row = (string | ReturnType<typeof value>)[];
function sheet(name: string, header: string[], rows: Row[]) {
  const body = [header, ...rows]
    .map(
      (row, index) =>
        '<Row>' +
        row
          .map((cell) => {
            if (typeof cell === 'string')
              return `<Cell ss:StyleID="${index ? 'Body' : 'Heading'}"><Data ss:Type="String">${xml(cell)}</Data></Cell>`;
            return `<Cell ss:StyleID="${cell.style}"><Data ss:Type="Number">${cell.text}</Data></Cell>`;
          })
          .join('') +
        '</Row>',
    )
    .join('');
  return `<Worksheet ss:Name="${name}"><Table ss:DefaultRowHeight="22">${header.map((label) => `<Column ss:Width="${label === '지출명' ? 180 : 94}"/>`).join('')}${body}</Table></Worksheet>`;
}
function requireMatch(ok: boolean) {
  if (!ok) throw new Error('Settlement details do not match');
}
export type { FundSnapshot } from './fund-review';
export function settlementBook(
  settlement: GetTripSettlementResponse,
  expenses: DayExpenseListItem[],
  selected: readonly string[] = [],
  fund?: readonly FundSnapshot[],
) {
  const fundRows: Row[] = [];
  if (fund) {
    const paid = expenses.filter((e) => e.walletSource === 'fund');
    const currencies = new Set(fund.map((b) => b.currency));
    requireMatch(currencies.size === fund.length && paid.every((e) => currencies.has(e.currency)));
    for (const balance of fund) {
      const {
        currency,
        fundMinor,
        fundDepositMinor: deposit,
        fundTransferMinor: transfer,
        fundAdjustmentMinor: adjust,
      } = balance;
      const debits = paid.filter((e) => e.currency === currency);
      if (deposit !== undefined || transfer !== undefined || adjust !== undefined) {
        if (deposit === undefined || transfer === undefined || adjust === undefined)
          throw new Error('Incomplete fund balance');
        const spent = debits.reduce((sum, e) => sum + BigInt(e.amountMinor), 0n);
        requireMatch(BigInt(deposit) + BigInt(transfer) + BigInt(adjust) - spent === BigInt(fundMinor));
        for (const [label, minor] of [
          ['공금 입금', deposit],
          ['개인 지갑에서 이체', transfer],
          ['잔액 조정', adjust],
        ] as const) {
          if (!balance.fundEntries && minor) fundRows.push(['', label, currency, value(minor, currency), '', '']);
        }
      }
      const review = fundReview(balance, expenses);
      if (balance.fundEntries) {
        requireMatch(review.difference === 0);
        for (const row of review.rows) {
          fundRows.push([
            row.when,
            row.label,
            currency,
            row.expense ? '' : value(row.minor, currency),
            row.expense ? value(-row.minor, currency) : '',
            '',
          ]);
        }
      } else
        for (const e of debits)
          fundRows.push([e.expenseDate, e.displayTitle, currency, '', value(e.amountMinor, currency), '']);
      fundRows.push(['', '조회 시점 잔액', currency, '', '', value(fundMinor, currency)]);
    }
  }
  const included = expenses
    .filter((e) => e.includeInSettlement)
    .sort((a, b) => a.expenseDate.localeCompare(b.expenseDate));
  const expenseLabels = new Map(
    included.map((expense, i) => [
      expense.id,
      selected.includes(expense.id) ? expense.displayTitle : '지출 ' + (i + 1),
    ]),
  );
  const summary: Row[] = [],
    transfers: Row[] = [],
    details: Row[] = [];
  const conversions: Row[] = [],
    items: Row[] = [],
    proofs: Row[] = [];
  const names = new Map<string, string>();
  const seen = new Set<string>();
  for (const group of settlement.currencySummaries) {
    for (const { participant: p } of group.balances) {
      if (p.participantId) names.set(p.participantId, p.displayName.trim() || '참여자');
    }
  }
  const counts = new Map<string, number>();
  for (const [id, name] of names) {
    const index = (counts.get(name) ?? 0) + 1;
    counts.set(name, index);
    if (index > 1) names.set(id, `${name} (${index})`);
  }
  const ids = Array.from(names.keys());
  const person = (id: string | null) => {
    if (!id || !names.has(id)) throw new Error('Missing participant');
    return names.get(id)!;
  };
  for (const group of settlement.currencySummaries) {
    const currency = group.currency;
    const money = (minor: number) => value(minor, currency);
    const paid = new Map<string, number>(),
      share = new Map<string, number>();
    for (const e of included.filter((row) => row.currency === currency)) {
      const expenseLabel = expenseLabels.get(e.id)!;
      requireMatch(!seen.has(e.id));
      seen.add(e.id);
      const contributions = e.payments ?? [{ participantId: e.payer.participantId, amountMinor: e.amountMinor }];
      requireMatch(contributions.reduce((sum, p) => sum + p.amountMinor, 0) === e.amountMinor);
      const payer = contributions
        .map((p) => {
          const name = person(p.participantId);
          paid.set(p.participantId!, (paid.get(p.participantId!) ?? 0) + p.amountMinor);
          return e.payments ? name + ' ' + formatAmountInput(p.amountMinor, currency) : name;
        })
        .join(', ');
      const amounts = new Map<string, number>();
      for (const split of e.splits) {
        const id = split.participant.participantId;
        if (!id || !names.has(id)) throw new Error('Missing split participant');
        amounts.set(id, (amounts.get(id) ?? 0) + split.amountMinor);
        share.set(id, (share.get(id) ?? 0) + split.amountMinor);
      }
      requireMatch([...amounts.values()].reduce((a, b) => a + b, 0) === e.amountMinor);
      if (selected.includes(e.id)) {
        const calculation = unpackCalculation(e.calculation, e);
        const prefix = [e.expenseDate, e.displayTitle];
        if (e.receipt?.exists) proofs.push([...prefix, currency, money(e.amountMinor), '영수증 첨부']);
        const { fx, mixed } = calculation ?? {};
        if (fx) {
          const amount = parseAmountMinor(fx.amount, fx.currency);
          if (amount.ok)
            conversions.push([
              ...prefix,
              fx.currency,
              value(amount.amountMinor, fx.currency),
              reasons[fx.basis],
              money(e.amountMinor),
            ]);
        }
        if (mixed) {
          const source = mixed.sourceCurrency;
          const original = parseAmountMinor(mixed.sourceInput, source);
          if (!original.ok) throw new Error('Invalid receipt');
          let shared = original.amountMinor;
          for (const p of mixed.people) {
            const parsed = parseAmountMinor(p.amountInput, source);
            const personal = parsed.ok ? parsed.amountMinor : 0;
            shared -= personal;
            items.push([...prefix, '개인 합계', person(p.participantId), source, value(personal, source), '']);
          }
          items.push([
            ...prefix,
            '공동 구매',
            mixed.people.map((p) => person(p.participantId)).join(', '),
            source,
            value(shared, source),
            '균등 분할',
          ]);
          for (const row of mixed.items) {
            const price = parseAmountMinor(row.priceInput, source);
            if (!price.ok) continue;
            const quantities = mixed.people
              .filter((p) => Number(row.quantities[p.participantId]) > 0)
              .map((p) => person(p.participantId) + ' × ' + row.quantities[p.participantId]);
            items.push([
              ...prefix,
              row.name || '품목',
              quantities.join(', '),
              source,
              value(price.amountMinor, source),
              '개인 합계에 포함',
            ]);
          }
        }
      }
      details.push([
        e.expenseDate,
        expenseLabel,
        currency,
        payer,
        money(e.amountMinor),
        ...ids.map((id) => money(amounts.get(id) ?? 0)),
      ]);
      for (const refund of e.refunds ?? []) {
        for (const a of refund.allocations) {
          const receiver = refund.receiverParticipantId;
          paid.set(receiver, (paid.get(receiver) ?? 0) - a.amountMinor);
          share.set(a.participantId, (share.get(a.participantId) ?? 0) - a.amountMinor);
          details.push([
            refund.refundDate,
            expenseLabel + ' · ' + (selected.includes(e.id) ? a.item + ' ' : '') + '환불',
            currency,
            person(receiver),
            money(-a.amountMinor),
            ...ids.map((id) => money(id === a.participantId ? -a.amountMinor : 0)),
          ]);
        }
      }
    }
    const nets = new Map<string, number>();
    requireMatch(
      group.totalPaidMinor === group.totalShareMinor &&
        group.balances.reduce((total, b) => total + b.paidMinor, 0) === group.totalPaidMinor,
    );
    for (const b of group.balances) {
      const id = b.participant.participantId;
      if (!id && !b.paidMinor && !b.shareMinor) continue;
      if (!id) throw new Error('Missing participant');
      requireMatch(!nets.has(id) && b.netMinor === b.paidMinor - b.shareMinor);
      nets.set(id, b.netMinor);
      const label = person(id);
      requireMatch((paid.get(id) ?? 0) === b.paidMinor && (share.get(id) ?? 0) === b.shareMinor);
      paid.delete(id);
      share.delete(id);
      summary.push([currency, label, money(b.paidMinor), money(b.shareMinor), money(b.netMinor)]);
    }
    requireMatch(paid.size === 0 && share.size === 0);
    for (const t of group.suggestedTransfers) {
      const from = t.fromParticipant.participantId,
        to = t.toParticipant.participantId;
      if (!from || !to || !nets.has(from) || !nets.has(to) || from === to || t.amountMinor <= 0)
        throw new Error('Invalid transfer');
      nets.set(from, nets.get(from)! + t.amountMinor);
      nets.set(to, nets.get(to)! - t.amountMinor);
      transfers.push([
        currency,
        person(t.fromParticipant.participantId),
        person(t.toParticipant.participantId),
        money(t.amountMinor),
      ]);
    }
    requireMatch([...nets.values()].every((amount) => amount === 0));
  }
  requireMatch((included.length > 0 || fundRows.length > 0) && seen.size === included.length);
  return (
    '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>' +
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles>' +
    '<Style ss:ID="Heading"><Font ss:Bold="1" ss:Color="#22242A"/><Interior ss:Color="#FFE6DC" ss:Pattern="Solid"/></Style>' +
    '<Style ss:ID="Body"><Alignment ss:Vertical="Center"/></Style><Style ss:ID="Whole"><NumberFormat ss:Format="#,##0"/></Style><Style ss:ID="Decimal"><NumberFormat ss:Format="#,##0.00"/></Style></Styles>' +
    sheet('정산 요약', ['통화', '이름', '결제액', '부담액', '순액 (+받음)'], summary) +
    sheet('송금 제안', ['통화', '보낼 사람', '받을 사람', '금액'], transfers) +
    sheet('정산 대상 지출', ['결제일', '지출명', '통화', '결제자', '금액', ...names.values()], details) +
    (conversions.length
      ? sheet('환산 근거', ['결제일', '지출명', '원통화', '원금', '기준', '원화 금액'], conversions)
      : '') +
    (items.length ? sheet('품목', ['결제일', '지출명', '내역', '참여자와 수량', '통화', '금액', '배분'], items) : '') +
    (proofs.length ? sheet('증빙 목록', ['결제일', '지출명', '통화', '금액', '증빙'], proofs) : '') +
    (fundRows.length
      ? sheet('공금', ['기록 시각·결제일', '내역', '통화', '입금·조정', '공금 지출', '잔액'], fundRows)
      : '') +
    '</Workbook>'
  );
}
