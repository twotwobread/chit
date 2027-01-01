import { useEffect, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { TripsService, type Expense, type ExpenseRefund, type TripParticipantListItem } from '@i-um/api-contract';
import { runAuthenticatedRequest } from '../auth/client';
import { Card, InlineAction, SecondaryButton } from '../design';
import { reasons, unpackCalculation } from '../trips/calculation';
import { formatMoney, isSupportedCurrency } from '../trips/currencies';
import { parseAmountMinor } from '../trips/quick-expense';
import { walletRequestId } from '../trips/wallet-ledger';

type Props = {
  expense: Expense;
  participants: TripParticipantListItem[];
  canRecord: boolean;
  onRecorded: (id: string) => void;
};
export function ExpenseRefunds({ expense, participants, canRecord, onRecorded }: Props) {
  const [records, setRecords] = useState<ExpenseRefund[]>([]);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('');
  const [date, setDate] = useState('');
  const [item, setItem] = useState('');
  const [itemIndex, setItemIndex] = useState<number>();
  const [receiver, setReceiver] = useState(expense.payer.participantId ?? '');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const original = unpackCalculation(expense.calculation, expense);
  const [currency, setCurrency] = useState<string>(original?.fx?.currency ?? '');
  const [foreign, setForeign] = useState('');
  const [basis, setBasis] = useState(original?.fx ? reasons[original.fx.basis] : '');
  const [busy, setBusy] = useState(false);
  const pending = useRef<ExpenseRefund | null>(null);
  const writing = useRef(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    runAuthenticatedRequest(() => TripsService.listExpenseRefunds(expense.tripId, expense.id))
      .then((value) => {
        if (active) {
          setRecords(value);
          if (value.length) onRecorded(expense.id);
          setMessage('');
          setLoaded(true);
        }
      })
      .catch(() => {
        if (active) setMessage('환불 내역을 불러오지 못했어요.');
      });
    return () => {
      active = false;
    };
  }, [expense.tripId, expense.id, reload, onRecorded]);
  const name = (id: string) => participants.find((p) => p.participantId === id)?.displayName ?? '이전 참여자';
  const money = (amount: number) => formatMoney(amount, expense.currency);
  const total = records.reduce((sum, r) => r.allocations.reduce((n, a) => n + a.amountMinor, sum), 0);
  async function submit() {
    if (writing.current) return;
    let body = pending.current;
    if (!body) {
      const allocations: ExpenseRefund['allocations'] = [];
      for (const [participantId, value] of Object.entries(amounts)) {
        if (!value.trim()) continue;
        const parsed = parseAmountMinor(value, expense.currency);
        if (!parsed.ok) {
          setMessage('대상자별 환불액을 확인해 주세요.');
          return;
        }
        allocations.push({ participantId, amountMinor: parsed.amountMinor, item: item.trim(), itemIndex });
      }
      if (!item.trim() || !receiver || !allocations.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        setMessage('환불일, 품목, 수령자와 대상자별 금액을 확인해 주세요.');
        return;
      }
      body = { refundDate: date, receiverParticipantId: receiver, allocations, operationId: walletRequestId() };
      if (currency || foreign || basis) {
        if (!isSupportedCurrency(currency) || currency === expense.currency || !basis.trim()) {
          setMessage('환산 통화와 근거를 확인해 주세요.');
          return;
        }
        const parsed = parseAmountMinor(foreign, currency);
        if (!parsed.ok) {
          setMessage('환산에 사용한 금액을 확인해 주세요.');
          return;
        }
        body.conversion = { currency, amountMinor: parsed.amountMinor, basis };
      }
      pending.current = body;
    }
    const request = body;
    writing.current = true;
    setBusy(true);
    try {
      await runAuthenticatedRequest(() => TripsService.recordExpenseRefund(expense.tripId, expense.id, request));
      setRecords((previous) =>
        previous.some((r) => r.operationId === request.operationId) ? previous : [...previous, request],
      );
      pending.current = null;
      onRecorded(expense.id);
      setOpen(false);
      setAmounts({});
      setItem('');
      setItemIndex(undefined);
      setForeign('');
      setMessage('환불을 기록했어요.');
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (status && status >= 400 && status < 500) {
        pending.current = null;
        setMessage('등록할 수 없어요. 원금과 대상자별 잔액, 권한 및 마감 여부를 확인해 주세요.');
      } else setMessage('등록 결과를 확인하지 못했어요. 같은 내용으로 다시 시도해 주세요.');
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  const editable = !busy && !pending.current;
  return (
    <Card>
      <Text accessibilityRole="header">부분 환불</Text>
      {!loaded && message ? (
        <InlineAction label="환불 내역 다시 불러오기" onPress={() => setReload((n) => n + 1)} />
      ) : null}
      {loaded ? (
        <Text>
          원결제 {money(expense.amountMinor)} · 환불 {money(total)} · 남은 금액 {money(expense.amountMinor - total)}
        </Text>
      ) : null}
      {total > 0 && original?.fx && (
        <Text>
          원결제 환산 · {original.fx.amount} {original.fx.currency} → {money(expense.amountMinor)} ·{' '}
          {reasons[original.fx.basis]}
        </Text>
      )}
      {total > 0 &&
        expense.includeInSettlement &&
        participants.map((p) => {
          const id = p.participantId;
          const paid =
            expense.payments
              ?.filter((part) => part.participantId === id)
              .reduce((sum, part) => sum + part.amountMinor, 0) ??
            (expense.payer.participantId === id ? expense.amountMinor : 0);
          const share = expense.splits
            .filter((split) => split.participant.participantId === id)
            .reduce((sum, split) => sum + split.amountMinor, 0);
          const before = paid - share;
          let after = before;
          for (const r of records) {
            for (const a of r.allocations) {
              if (a.participantId === id) after += a.amountMinor;
              if (r.receiverParticipantId === id) after -= a.amountMinor;
            }
          }
          if (!before && !after) return null;
          const direction = (net: number) =>
            net === 0 ? '정산 없음' : money(Math.abs(net)) + (net > 0 ? ' 받음' : ' 보냄');
          return (
            <Text key={id}>
              {p.displayName} · 이 지출 기준 {direction(before)} → {direction(after)}
            </Text>
          );
        })}
      {records.map((r) => (
        <View key={r.operationId}>
          <Text>
            {r.refundDate} · 수령 {name(r.receiverParticipantId)}
          </Text>
          {r.allocations.map((a, i) => (
            <Text key={i}>
              {a.item} · {name(a.participantId)} {money(a.amountMinor)}
            </Text>
          ))}
          {r.conversion && (
            <Text>
              {formatMoney(r.conversion.amountMinor, r.conversion.currency)} · {r.conversion.basis}
            </Text>
          )}
        </View>
      ))}
      {canRecord && loaded && !open && <InlineAction label="환불 추가" onPress={() => setOpen(true)} />}
      {open && (
        <View>
          <TextInput
            editable={editable}
            accessibilityLabel="환불일"
            placeholder="환불일 YYYY-MM-DD"
            value={date}
            onChangeText={setDate}
          />
          {original?.mixed?.items.map((row, i) => (
            <InlineAction
              key={i}
              disabled={!editable}
              label={row.name}
              onPress={() => {
                setItem(row.name);
                setItemIndex(i);
              }}
            />
          ))}
          <TextInput
            editable={editable}
            accessibilityLabel="환불 품목"
            placeholder="환불 품목"
            value={item}
            maxLength={120}
            onChangeText={(value) => {
              setItem(value);
              setItemIndex(undefined);
            }}
          />
          <Text>환불 수령자</Text>
          {participants.map((p) => (
            <InlineAction
              disabled={!editable}
              key={p.participantId}
              label={p.displayName + (p.participantId === receiver ? ' · 선택됨' : '')}
              onPress={() => setReceiver(p.participantId)}
            />
          ))}
          {expense.splits.map(
            ({ participant: p }) =>
              p.participantId && (
                <TextInput
                  editable={editable}
                  key={p.participantId}
                  keyboardType="decimal-pad"
                  accessibilityLabel={p.displayName + ' 환불액'}
                  placeholder={p.displayName + ' 환불액 (' + expense.currency + ')'}
                  value={amounts[p.participantId] ?? ''}
                  onChangeText={(v) => setAmounts({ ...amounts, [p.participantId!]: v })}
                />
              ),
          )}
          <Text>환산한 경우</Text>
          <TextInput
            editable={editable}
            accessibilityLabel="환산 통화"
            placeholder="통화 코드"
            autoCapitalize="characters"
            value={currency}
            onChangeText={(v) => setCurrency(v.toUpperCase())}
          />
          <TextInput
            editable={editable}
            accessibilityLabel="환산 금액"
            placeholder="해당 통화 금액"
            keyboardType="decimal-pad"
            value={foreign}
            onChangeText={setForeign}
          />
          <TextInput
            editable={editable}
            accessibilityLabel="환산 근거"
            placeholder="환율 또는 실제 청구 근거"
            value={basis}
            onChangeText={setBasis}
          />
          <SecondaryButton
            disabled={busy}
            label={pending.current ? '같은 환불 다시 시도' : '환불 기록'}
            onPress={() => void submit()}
          />
        </View>
      )}
      {!!message && <Text accessibilityLiveRegion="polite">{message}</Text>}
    </Card>
  );
}
