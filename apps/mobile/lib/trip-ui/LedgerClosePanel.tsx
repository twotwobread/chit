import { useCallback, useRef, useState } from 'react';
import { Alert, Text } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { EventsService, type LedgerClosePreview } from '@i-um/api-contract';
import { runAuthenticatedRequest } from '../auth/client';
import { PrimaryButton, SectionCard, SecondaryButton } from '../design';
import { ledgerMoney } from '../trips/ledger-money';

export function LedgerClosePanel({
  eventId,
  onClosed,
  onClosing,
}: {
  eventId: string;
  onClosing?: () => void;
  onClosed?: (closed: boolean) => void;
}) {
  const [state, setState] = useState<LedgerClosePreview | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const load = useCallback(
    async (active: () => boolean = () => true) => {
      try {
        const p: LedgerClosePreview = await runAuthenticatedRequest(() => EventsService.previewLedgerClose(eventId));
        if (active()) {
          setState(p);
          onClosed?.(p.closed);
        }
      } catch {
        if (active()) {
          setState(null);
          setMessage('장부 상태를 불러오지 못했어요.');
        }
      }
    },
    [eventId, onClosed],
  );
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setState(null);
      setMessage('');
      void load(() => active);
      return () => {
        active = false;
      };
    }, [load]),
  );
  const close = async (revision: string) => {
    if (pending.current) return;
    pending.current = true;
    onClosing?.();
    setBusy(true);
    try {
      await runAuthenticatedRequest(() => EventsService.closeLedger(eventId, { revision }));
      setMessage('');
    } catch {
      setMessage('마감 여부와 최신 금액을 다시 확인해주세요.');
    } finally {
      await load();
      pending.current = false;
      setBusy(false);
    }
  };
  if (!state) return message ? <SecondaryButton label="장부 상태 다시 확인" onPress={() => void load()} /> : null;
  if (state.closed)
    return (
      <SectionCard title="마감된 장부">
        <Text>지출과 정산 요청은 변경하거나 삭제할 수 없어요.</Text>
      </SectionCard>
    );
  if (!state.canClose) return null;
  return (
    <SectionCard title="장부 마감" helper="모든 참여자가 지출 입력을 마쳤는지 확인해주세요.">
      {message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}
      <PrimaryButton
        label="장부 마감하고 정산 요청"
        loading={busy}
        onPress={() =>
          Alert.alert(
            '장부를 영구 마감할까요?',
            state.transfers
              .map((t) => `${t.sender} → ${t.receiver}　${ledgerMoney(t.amountMinor, t.currency)}`)
              .join('\n') + '\n\n마감하면 지출 추가·수정·삭제와 요청 취소가 불가능합니다.',
            [
              { text: '돌아가기', style: 'cancel' },
              { text: '확인하고 마감', style: 'destructive', onPress: () => void close(state.revision) },
            ],
          )
        }
      />
    </SectionCard>
  );
}
