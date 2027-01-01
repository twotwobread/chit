import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Image, View } from 'react-native';
import type { SupportedCurrency } from '@i-um/api-contract';
import { FilterChip, InlineAction, TextInputField, theme } from '../design';
import { getStoredAuthUser } from '../auth/client';
import { formatMoney, supportedCurrencies } from '../trips/currencies';
import { createTripExpense } from '../trips/expense-api';
import { formatAmountInput, parseAmountMinor, type QuickExpensePayerOption } from '../trips/quick-expense';
import type { ReceiptCandidate, ReceiptReview } from '../trips/receipt-candidates';
import type { receiptPhotoInbox } from '../trips/receipt-photo-inbox';
import { V3Button, V3Label } from './SecondaryScreenRows';

export function ReceiptCandidateReview({
  inbox,
  review,
  user,
  tripId,
  currency,
  payers,
  date,
  disabled,
  refresh,
}: {
  inbox: ReturnType<typeof receiptPhotoInbox>;
  review: ReceiptReview;
  user: string;
  tripId: string;
  currency: SupportedCurrency;
  payers: QuickExpensePayerOption[];
  date: string;
  disabled: boolean;
  refresh: (review: ReceiptReview) => void;
}) {
  const [preview, setPreview] = useState('');
  const [chooseCurrency, showCurrencies] = useState(false);
  const [editor, setEditor] = useState<'new' | ReceiptCandidate | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState(currency);
  const [kind, setKind] = useState<'purchase' | 'topup'>('purchase');
  const [confirming, setConfirming] = useState('');
  const [expenseDate, setDate] = useState(date);
  const [payer, setPayer] = useState('');
  const [participants, setParticipants] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const locked = disabled || busy;
  const linksOnly = editor && editor !== 'new' && editor.status !== 'pending';
  const toggle = (all: string[], id: string) => (all.includes(id) ? all.filter((v) => v !== id) : [...all, id]);
  const open = (c?: ReceiptCandidate) => {
    setConfirming('');
    setEditor(c ?? 'new');
    setPreview(c?.photoIds[0] ?? '');
    showCurrencies(false);
    setTitle(c?.title ?? '');
    setUnit(c?.currency ?? currency);
    setKind(c?.kind ?? 'purchase');
    setSelected(c?.photoIds ?? []);
    setAmount(c ? formatAmountInput(c.amountMinor, c.currency) : '');
    setMessage('');
  };
  async function run(work: () => Promise<void>) {
    if (active.current || disabled) return;
    active.current = true;
    setBusy(true);
    setMessage('');
    try {
      if ((await getStoredAuthUser()).id !== user) throw new Error('계정을 다시 확인해 주세요.');
      await work();
      setEditor(null);
      setConfirming('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '처리하지 못했어요. 다시 시도해 주세요.');
    } finally {
      try {
        refresh(await inbox.review());
      } catch {
        setMessage('보관함을 다시 열어 주세요.');
      }
      active.current = false;
      setBusy(false);
    }
  }
  async function save() {
    if (!editor) return;
    if (linksOnly) return inbox.linkPhotos(editor.id, selected);
    const parsed = parseAmountMinor(amount, unit);
    if (!parsed.ok) throw new Error(parsed.message);
    await inbox.saveCandidate(
      { title: title.trim(), kind, amountMinor: parsed.amountMinor, currency: unit, photoIds: selected },
      editor === 'new' ? undefined : editor.id,
    );
  }
  function startConfirm(c: ReceiptCandidate) {
    setEditor(null);
    setConfirming(c.id);
    setDate(date);
    setMessage('');
    setPayer(payers.find((p) => p.selected)?.participantId ?? '');
    setParticipants(payers.map((p) => p.participantId));
  }
  async function confirm(c: ReceiptCandidate) {
    await inbox.confirmCandidate(
      c.id,
      { payerParticipantId: payer, participantIds: participants, expenseDate },
      async (request) => {
        if ((await getStoredAuthUser()).id !== user) throw new Error('계정을 다시 확인해 주세요.');
        try {
          return (await createTripExpense(tripId, request)).expense.id;
        } catch (error) {
          if (error && typeof error === 'object' && 'status' in error && [400, 422].includes(Number(error.status)))
            throw error;
          throw new Error('저장 결과를 확인하지 못했어요. 연결되면 같은 거래로 다시 확인해 주세요.');
        }
      },
    );
  }
  const previewPhoto = review.photos.find((p) => p.id === preview);
  const wrap = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: theme.space[2] };
  return (
    <View style={{ gap: theme.space[2] }}>
      {!editor && <V3Button label="사진에서 거래 나누기" tone="pale" disabled={locked} onPress={() => open()} />}
      {editor && (
        <>
          <V3Label>이 거래를 보여 주는 사진을 모두 선택해 주세요.</V3Label>
          <View style={wrap}>
            {review.photos.map((photo, index) => (
              <FilterChip
                key={photo.id}
                label={`사진 ${index + 1}`}
                leading={
                  <Image source={{ uri: photo.uri }} style={{ width: 48, height: 64, borderRadius: theme.radius.md }} />
                }
                selected={selected.includes(photo.id)}
                disabled={locked}
                onPress={() => {
                  setSelected(toggle(selected, photo.id));
                  setPreview(photo.id);
                }}
              />
            ))}
          </View>
          {previewPhoto && (
            <Image
              accessibilityLabel="선택한 증빙 사진"
              resizeMode="contain"
              source={{ uri: previewPhoto.uri }}
              style={{ width: '100%', height: 320 }}
            />
          )}
          {!linksOnly && (
            <>
              <View style={wrap}>
                {(['purchase', 'topup'] as const).map((k) => (
                  <FilterChip
                    key={k}
                    label={k === 'purchase' ? '실제 소비' : '페이 충전'}
                    disabled={locked}
                    selected={kind === k}
                    onPress={() => setKind(k)}
                  />
                ))}
              </View>
              <TextInputField label="거래명" value={title} disabled={locked} onChangeText={setTitle} />
              <TextInputField
                label="금액"
                keyboardType="decimal-pad"
                value={amount}
                disabled={locked}
                onChangeText={setAmount}
              />
              <InlineAction
                label={`통화 · ${unit}`}
                expanded={chooseCurrency}
                disabled={locked}
                onPress={() => showCurrencies(!chooseCurrency)}
              />
              {chooseCurrency && (
                <View style={wrap}>
                  {supportedCurrencies.map((v) => (
                    <FilterChip
                      key={v}
                      label={v}
                      selected={v === unit}
                      disabled={locked}
                      onPress={() => {
                        setUnit(v);
                        showCurrencies(false);
                      }}
                    />
                  ))}
                </View>
              )}
            </>
          )}
          <V3Button
            label={linksOnly ? '증빙 연결 저장' : '미정리 후보 저장'}
            disabled={locked}
            onPress={() => void run(save)}
          />
          {editor !== 'new' && editor.status === 'confirmed' && (
            <InlineAction
              label="이 기기의 연결 기록 삭제 · 지출과 사진 유지"
              disabled={locked}
              onPress={() => void run(() => inbox.removeCandidate(editor.id))}
            />
          )}
          <InlineAction label="편집 취소" disabled={locked} onPress={() => setEditor(null)} />
        </>
      )}
      {review.candidates.map((c) => (
        <View key={c.id} style={{ gap: theme.space[1] }}>
          <V3Label>
            {c.title} · {formatMoney(c.amountMinor, c.currency)} · {c.kind === 'topup' ? '충전' : '소비'} ·{' '}
            {c.status === 'confirmed' ? '정리 완료' : c.status === 'sending' ? '저장 결과 확인 필요' : '미정리'}
          </V3Label>
          <V3Label>
            연결된 사진 {c.photoIds.map((id) => review.photos.findIndex((p) => p.id === id) + 1).join(', ')}
          </V3Label>
          {!editor && (
            <>
              <InlineAction
                label={c.status === 'pending' ? '후보·증빙 편집' : '연결된 증빙 편집'}
                disabled={locked}
                onPress={() => open(c)}
              />
              {c.status === 'pending' && confirming !== c.id && (
                <InlineAction label="이 후보 검토" disabled={locked} onPress={() => startConfirm(c)} />
              )}
              {c.expenseId && payers.length > 0 && (
                <InlineAction
                  label="확정한 지출 열기"
                  disabled={locked}
                  onPress={() =>
                    router.push({
                      pathname: '/trips/[tripId]/expenses/[expenseId]/edit',
                      params: { tripId, expenseId: c.expenseId! },
                    })
                  }
                />
              )}
              {c.status === 'sending' && payers.length > 0 && (
                <InlineAction
                  label="저장 결과 다시 확인"
                  disabled={locked}
                  onPress={() => void run(() => confirm(c))}
                />
              )}
              {confirming === c.id && c.status === 'pending' && (
                <>
                  {c.kind === 'purchase' ? (
                    <>
                      <TextInputField
                        label="결제일 (YYYY-MM-DD)"
                        value={expenseDate}
                        onChangeText={setDate}
                        disabled={locked}
                      />
                      <V3Label>{payers.length ? '결제자' : '연결되면 장부에서 결제자를 선택해 확정해 주세요.'}</V3Label>
                      <View style={wrap}>
                        {payers.map((p) => (
                          <FilterChip
                            key={p.participantId}
                            label={p.displayName}
                            selected={payer === p.participantId}
                            disabled={locked}
                            onPress={() => setPayer(p.participantId)}
                          />
                        ))}
                      </View>
                      <V3Label>균등하게 나눌 사람</V3Label>
                      <View style={wrap}>
                        {payers.map((p) => (
                          <FilterChip
                            key={p.participantId}
                            label={p.displayName}
                            selected={participants.includes(p.participantId)}
                            disabled={locked}
                            onPress={() => setParticipants(toggle(participants, p.participantId))}
                          />
                        ))}
                      </View>
                    </>
                  ) : (
                    <V3Label>충전 증빙만 정리해요. 소비·정산·지갑 잔액에 더하지 않아요.</V3Label>
                  )}
                  <V3Button
                    label={c.kind === 'topup' ? '충전으로 정리' : '지출 확정 · 정산에 포함'}
                    disabled={locked || (c.kind === 'purchase' && !payers.length)}
                    onPress={() => void run(() => confirm(c))}
                  />
                  <InlineAction
                    label="후보 삭제 · 사진 유지"
                    disabled={locked}
                    onPress={() => void run(() => inbox.removeCandidate(c.id))}
                  />
                  <InlineAction label="나중에 검토" disabled={locked} onPress={() => setConfirming('')} />
                </>
              )}
            </>
          )}
        </View>
      ))}
      {message ? <V3Label>{message}</V3Label> : null}
    </View>
  );
}
