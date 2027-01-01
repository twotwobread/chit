import { getTripWallet } from '../trips/wallet-api';
import { formatMoney } from '../trips/currencies';
import { unpackCalculation, reasons } from '../trips/calculation';
import { ChoiceChip } from '../design';
import { useState } from 'react';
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
            !!b.fundDepositMinor ||
            !!b.fundTransferMinor ||
            !!b.fundAdjustmentMinor ||
            data.expenses.some((e) => e.walletSource === 'fund' && e.currency === b.currency),
        )
        .map(({ currency, fundMinor, fundDepositMinor, fundTransferMinor, fundAdjustmentMinor }) => ({
          currency,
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
      <V3Label>정산 대상 지출명과 모든 참여자의 이름·부담액이 포함돼요. 메모와 영수증 원본은 제외해요.</V3Label>
      {data.expenses
        .filter((e) => e.includeInSettlement)
        .map((e) => {
          const { fx, mixed } = unpackCalculation(e.calculation, e) ?? {};
          if (!fx && !mixed && !e.refunds?.length && !e.receipt?.exists) return null;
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
              label={e.displayTitle + ' · ' + details + ' 포함'}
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
      {fund?.map((b) => (
        <V3Label key={b.currency}>
          {b.currency} · {formatMoney(b.fundMinor, b.currency)}
        </V3Label>
      ))}
      <V3Button label="엑셀 정산표 저장 (.xml)" tone="plain" disabled={busy} onPress={() => void save()} />
      {status ? <Text accessibilityLiveRegion="polite">{status}</Text> : null}
    </>
  );
}
