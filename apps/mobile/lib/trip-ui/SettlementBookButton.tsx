import { useState } from 'react';
import { Platform, Share, Text } from 'react-native';
import * as Files from 'expo-file-system/legacy';
import type { DayExpenseListItem, GetTripSettlementResponse } from '@i-um/api-contract';
import { settlementBook } from '../trips/settlement-book';
import { V3Button, V3Label } from './SecondaryScreenRows';

export type BookData = { settlement: GetTripSettlementResponse; expenses: DayExpenseListItem[] };

export function SettlementBookButton({ data }: { data: BookData }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  async function save() {
    if (busy) return;
    setBusy(true);
    setStatus('');
    let file: string | undefined;
    try {
      let xml: string;
      try {
        xml = settlementBook(data.settlement, data.expenses);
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
      <V3Label>정산 대상 지출명과 모든 참여자의 이름·부담액이 포함돼요. 메모와 증빙은 제외해요.</V3Label>
      <V3Button label="엑셀 정산표 저장 (.xml)" tone="plain" disabled={busy} onPress={() => void save()} />
      {status ? <Text accessibilityLiveRegion="polite">{status}</Text> : null}
    </>
  );
}
