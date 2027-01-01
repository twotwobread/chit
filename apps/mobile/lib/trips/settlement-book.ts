import type { DayExpenseListItem, GetTripSettlementResponse, SupportedCurrency } from '@i-um/api-contract';
import { isZeroDecimalCurrency } from './currencies';
import { formatAmountInput } from './quick-expense';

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
export function settlementBook(settlement: GetTripSettlementResponse, expenses: DayExpenseListItem[]) {
  const included = expenses
    .filter((e) => e.includeInSettlement)
    .sort((a, b) => a.expenseDate.localeCompare(b.expenseDate));
  const summary: Row[] = [],
    transfers: Row[] = [],
    details: Row[] = [];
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
      requireMatch(!seen.has(e.id));
      seen.add(e.id);
      const payer = person(e.payer.participantId);
      const amounts = new Map<string, number>();
      for (const split of e.splits) {
        const id = split.participant.participantId;
        if (!id || !names.has(id)) throw new Error('Missing split participant');
        amounts.set(id, (amounts.get(id) ?? 0) + split.amountMinor);
        share.set(id, (share.get(id) ?? 0) + split.amountMinor);
      }
      requireMatch([...amounts.values()].reduce((a, b) => a + b, 0) === e.amountMinor);
      const id = e.payer.participantId!;
      paid.set(id, (paid.get(id) ?? 0) + e.amountMinor);
      details.push([
        e.expenseDate,
        e.displayTitle,
        currency,
        payer,
        money(e.amountMinor),
        ...ids.map((id) => money(amounts.get(id) ?? 0)),
      ]);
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
  requireMatch(included.length > 0 && seen.size === included.length);
  return (
    '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>' +
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles>' +
    '<Style ss:ID="Heading"><Font ss:Bold="1" ss:Color="#22242A"/><Interior ss:Color="#FFE6DC" ss:Pattern="Solid"/></Style>' +
    '<Style ss:ID="Body"><Alignment ss:Vertical="Center"/></Style><Style ss:ID="Whole"><NumberFormat ss:Format="#,##0"/></Style><Style ss:ID="Decimal"><NumberFormat ss:Format="#,##0.00"/></Style></Styles>' +
    sheet('정산 요약', ['통화', '이름', '결제액', '부담액', '순액 (+받음)'], summary) +
    sheet('송금 제안', ['통화', '보낼 사람', '받을 사람', '금액'], transfers) +
    sheet('정산 대상 지출', ['결제일', '지출명', '통화', '결제자', '금액', ...names.values()], details) +
    '</Workbook>'
  );
}
