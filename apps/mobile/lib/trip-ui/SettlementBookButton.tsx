import { Fragment, useState } from 'react';
import { fundReview } from '../trips/fund-review';
import { ProofCopy } from './ProofCopy';
import { getTripWallet } from '../trips/wallet-api';
import { formatMoney } from '../trips/currencies';
import { unpackCalculation, reasons } from '../trips/calculation';
import { ChoiceChip } from '../design';
import { Platform, Share, Text } from 'react-native';
import * as Files from 'expo-file-system/legacy';
import type { DayExpenseListItem, GetTripSettlementResponse } from '@i-um/api-contract';
import { settlementBook, type FundSnapshot } from '../trips/settlement-book';
import { V3Button, V3Label } from './SecondaryScreenRows';

export type BookData = { tripId: string; settlement: GetTripSettlementResponse; expenses: DayExpenseListItem[] };

export function SettlementBookButton({ data }: { data: BookData }) {
  const [selection, select] = useState<{ data: BookData; ids: string[] }>({ data, ids: [] });
  const selected = selection.data.expenses === data.expenses ? selection.ids : [];
  const [busy, setBusy] = useState(false);
  const [fund, setFund] = useState<FundSnapshot[]>();
  async function toggleFund() {
    if (fund) {
      setFund(undefined);
      return;
    }
    setBusy(true);
    setStatus('');
    try {
      const { balances } = await getTripWallet(data.tripId);
      const rows = balances
        .filter(
          (b) =>
            b.fundMinor !== 0 ||
            !!b.fundEntries?.length ||
            !!b.fundDepositMinor ||
            !!b.fundTransferMinor ||
            !!b.fundAdjustmentMinor ||
            data.expenses.some((e) => e.walletSource === 'fund' && e.currency === b.currency),
        )
        .map(({ currency, fundEntries, fundMinor, fundDepositMinor, fundTransferMinor, fundAdjustmentMinor }) => ({
          currency,
          fundEntries,
          fundMinor,
          fundDepositMinor,
          fundTransferMinor,
          fundAdjustmentMinor,
        }));
      if (rows.length) setFund(rows);
      else setStatus('표시할 공금 내역이 없어요.');
    } catch {
      setStatus('공금 잔액을 불러오지 못했어요. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  const [status, setStatus] = useState('');
  async function save() {
    if (busy) return;
    setBusy(true);
    setStatus('');
    let file: string | undefined;
    try {
      let xml: string;
      try {
        xml = settlementBook(data.settlement, data.expenses, selected, fund);
      } catch {
        setStatus('참여자 또는 금액이 맞지 않아요. 정산 내역을 다시 불러와 주세요.');
        return;
      }
      const name = 'Chit-' + Date.now() + '.xml';
      if (Platform.OS === 'android') {
        const saf = Files.StorageAccessFramework;
        const permission = await saf.requestDirectoryPermissionsAsync();
        if (!permission.granted) return;
        const uri = await saf.createFileAsync(permission.directoryUri, name, 'application/xml');
        await Files.writeAsStringAsync(uri, xml);
        setStatus('정산표를 저장했어요.');
      } else if (Platform.OS === 'ios' && Files.cacheDirectory) {
        file = Files.cacheDirectory + name;
        await Files.writeAsStringAsync(file, xml);
        await Share.share({ url: file });
      } else setStatus('휴대폰에서 저장해 주세요.');
    } catch {
      setStatus('정산표를 저장하지 못했어요. 다시 시도해 주세요.');
    } finally {
      if (file) await Files.deleteAsync(file, { idempotent: true }).catch(() => undefined);
      setBusy(false);
    }
  }
  return (
    <>
      <V3Label>
        기본 정산표에는 참여자 이름·부담액과 지출 번호가 들어가요. 지출명을 공개하려면 아래에서 선택하세요.
      </V3Label>
      {data.expenses
        .filter((e) => e.includeInSettlement)
        .map((e) => {
          const { fx, mixed } = unpackCalculation(e.calculation, e) ?? {};

          const details = [
            e.refunds?.length && `환불 ${e.refunds.length}건`,
            fx && [fx.amount, fx.currency, reasons[fx.basis]].join(' '),
            mixed &&
              '개인별 금액' + (mixed.items.length ? ' · ' + mixed.items.map((i) => i.name || '품목').join(', ') : ''),
            e.receipt?.exists && '영수증 유무',
          ]
            .filter(Boolean)
            .join(' · ');
          const active = selected.includes(e.id);
          return (
            <ChoiceChip
              key={e.id}
              label={[e.displayTitle, details].filter(Boolean).join(' · ') + ' 포함'}
              selected={active}
              disabled={busy}
              onPress={() => select({ data, ids: active ? selected.filter((id) => id !== e.id) : [...selected, e.id] })}
            />
          );
        })}
      <ChoiceChip
        disabled={busy}
        selected={!!fund}
        onPress={() => void toggleFund()}
        label="공금 입금·이체·조정과 지출명, 잔액 포함"
      />
      {fund?.map((b) => {
        const review = fundReview(b, data.expenses);
        return (
          <Fragment key={b.currency}>
            <V3Label>
              {b.currency} · 잔돈 {formatMoney(b.fundMinor, b.currency)} ·{' '}
              {review.difference === undefined
                ? '개별 거래 검산 불가'
                : '차이(원장 − 잔액) ' + formatMoney(review.difference, b.currency)}
            </V3Label>
            {review.rows.map((row, i) => (
              <V3Label key={i}>
                {row.when} · {row.label} · {formatMoney(row.minor, b.currency)}
              </V3Label>
            ))}
          </Fragment>
        );
      })}
      <ProofCopy key={data.tripId} tripId={data.tripId} expenses={data.expenses} />
      <V3Button
        label="엑셀 정산표 저장 (.xml)"
        tone="plain"
        disabled={busy || (!fund && !data.expenses.some((e) => e.includeInSettlement))}
        onPress={() => void save()}
      />
      {status ? <Text accessibilityLiveRegion="polite">{status}</Text> : null}
    </>
  );
}
