import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Image, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  TripsService,
  type UpdateExpenseRequest,
  type Expense,
  type ExpenseSubmission,
  type ExpenseSubmissionList,
  type ExpenseSubmissionInput,
  type TripParticipantListItem,
} from '@i-um/api-contract';
import { runAuthenticatedRequest } from '../auth/client';
import { isApiStatus } from '../auth/errors';
import { Card, InlineAction, SecondaryButton, TextInputField, theme } from '../design';
import { buildSubmissionApproval, previewSubmission } from '../trips/submission-preview';
import { formatMoney } from '../trips/currencies';
import { replyReloadNotice } from '../trips/reply-reload-notice';
import { walletRequestId } from '../trips/wallet-ledger';

const labels = { pending: '검토 대기', approved: '승인 완료', rejected: '거절', superseded: '새 답장으로 교체' };
type Props = {
  expense: Expense;
  list?: ExpenseSubmissionList;
  participants: TripParticipantListItem[];
  review?: ExpenseSubmission;
  onApprove: (request: UpdateExpenseRequest) => Promise<void>;
  onReview: (r: ExpenseSubmission) => void;
  reload: () => Promise<void>;
  disabled: boolean;
};
function useReplyDraft() {
  const [reason, setReason] = useState('');
  const [items, setItems] = useState('');
  const [photo, setPhoto] = useState<string>();
  const [conflictAmount, setConflictAmount] = useState<Pick<Expense, 'amountMinor' | 'currency'>>();
  return { reason, setReason, items, setItems, photo, setPhoto, conflictAmount, setConflictAmount };
}

export function ExpenseSubmissions({ content }: { content?: Props }) {
  const draft = useReplyDraft();
  return content ? <SubmissionPanel {...content} draft={draft} /> : null;
}

function SubmissionPanel({
  draft,
  expense,
  list,
  participants,
  review,
  onReview,
  onApprove,
  reload,
  disabled,
}: Props & { draft: ReturnType<typeof useReplyDraft> }) {
  const { reason, setReason, items, setItems, photo, setPhoto } = draft;
  const [open, setOpen] = useState(Boolean(reason || items || photo));
  const [needsReload, setNeedsReload] = useState(false);
  const [viewing, setViewing] = useState<{ id: string; data: string }>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<ExpenseSubmissionInput | undefined>(undefined);
  const writing = useRef(false);
  const owner = expense.canEditCalculation;
  const notice =
    open && list && !owner && !needsReload && draft.conflictAmount
      ? replyReloadNotice(draft.conflictAmount, expense)
      : undefined;
  useEffect(() => {
    if (notice) AccessibilityInfo.announceForAccessibility(notice);
  }, [notice]);

  async function act(fn: () => Promise<void>) {
    if (writing.current || disabled) return;
    writing.current = true;
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setMessage(
        isApiStatus(e, 409)
          ? '지출 또는 답장이 바뀌었어요. 다시 불러와 주세요.'
          : e instanceof Error && !('status' in e)
            ? e.message
            : '처리하지 못했어요. 다시 시도해 주세요.',
      );
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  async function attach() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, base64: true });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset?.base64) throw new Error('사진을 읽지 못했어요. 다시 선택해 주세요.');
    if (asset.base64.length > 4 * Math.ceil(1048576 / 3) || asset.width * asset.height > 16000000)
      throw new Error('사진을 자르거나 크기를 줄여 주세요. 최대 1MB까지 첨부할 수 있어요.');
    setPhoto(asset.base64);
    pending.current = undefined;
  }
  async function submit() {
    if (!list || needsReload) return;
    if (!pending.current) {
      const rows = items.trim()
        ? items
            .trim()
            .split(/\r?\n/)
            .map((line) => {
              const match = /^([^=]+)=\s*(\d+)\s*$/.exec(line);
              if (!match || !match[1].trim() || Number(match[2]) > 1000000)
                throw new Error('품목마다 이름 = 수량을 한 줄씩 입력해 주세요.');
              return { name: match[1].trim(), quantity: Number(match[2]) };
            })
        : [];
      if (new Set(rows.map((r) => r.name)).size !== rows.length) throw new Error('같은 품목은 한 줄에 입력해 주세요.');
      if (!rows.length && !reason.trim() && !photo) throw new Error('품목, 이의 사유 또는 증빙을 입력해 주세요.');
      pending.current = {
        id: walletRequestId(),
        previousId: list.submissions[0]?.id,
        version: list.version,
        items: rows,
        reason,
        evidence: photo,
      };
    }
    const body = pending.current;
    try {
      await runAuthenticatedRequest(() => TripsService.submitExpenseReply(expense.tripId, expense.id, body));
    } catch (error) {
      if (isApiStatus(error, 409)) {
        pending.current = undefined;
        setNeedsReload(true);
        draft.setConflictAmount({ amountMinor: expense.amountMinor, currency: expense.currency });
      }
      throw error;
    }
    pending.current = undefined;
    draft.setConflictAmount(undefined);
    setReason('');
    setItems('');
    setPhoto(undefined);
    await reload();
  }
  const locked = disabled || busy;
  return (
    <Card>
      <InlineAction
        label={owner ? '동행 답장 검토' : '내 품목·이의 제출'}
        expanded={open}
        disabled={locked}
        onPress={() => setOpen(!open)}
      />
      {!open && !owner && list?.submissions[0] && <Text>최근 내 답장 · {labels[list.submissions[0].status]}</Text>}
      {open && (
        <View style={{ gap: theme.space[2] }}>
          {!list && <Text>답장을 불러오지 못했어요.</Text>}
          {list && !owner && (
            <>
              <Text>
                {expense.displayTitle} · {formatMoney(expense.amountMinor, expense.currency)}
              </Text>
              <Text>지출 작성자만 검토해요. 승인 전에는 부담액이 그대로예요.</Text>
              <TextInputField
                label="내 품목과 수량"
                placeholder={'예: ' + expense.displayTitle + ' = 0'}
                multiline
                value={items}
                onChangeText={(v) => {
                  setItems(v);
                  pending.current = undefined;
                }}
                disabled={locked}
              />
              <TextInputField
                label="이의 사유"
                maxLength={1000}
                multiline
                value={reason}
                onChangeText={(v) => {
                  setReason(v);
                  pending.current = undefined;
                }}
                disabled={locked}
              />
              <SecondaryButton
                label={photo ? '증빙 사진 바꾸기' : '비공개 증빙 첨부'}
                disabled={locked}
                onPress={() => void act(attach)}
              />
              {photo && (
                <Image
                  accessibilityLabel="제출할 증빙 미리보기"
                  source={{ uri: 'data:image/jpeg;base64,' + photo }}
                  resizeMode="contain"
                  style={{ height: 180 }}
                />
              )}
              {photo && (
                <InlineAction
                  label="첨부 취소"
                  disabled={locked}
                  onPress={() => {
                    setPhoto(undefined);
                    pending.current = undefined;
                  }}
                />
              )}
              {notice && <Text>{notice}</Text>}
              <SecondaryButton label="답장 제출" disabled={locked || needsReload} onPress={() => void act(submit)} />
            </>
          )}
          {owner && list?.submissions.length === 0 && <Text>아직 제출된 답장이 없어요.</Text>}
          {list?.submissions.map((r) => (
            <View key={r.id} style={{ gap: theme.space[1] }}>
              <Text>
                {participants.find((p) => p.participantId === r.participantId)?.displayName} ·{' '}
                {r.version !== list.version && r.status === 'pending'
                  ? '지출 변경됨 · 최신 지출을 확인하고 다시 제출해 주세요.'
                  : labels[r.status]}
              </Text>
              {r.items.map((i) => (
                <Text key={i.name}>
                  {i.name} · {i.quantity}개
                </Text>
              ))}
              {r.reason && <Text>{r.reason}</Text>}
              {r.hasEvidence && (
                <InlineAction
                  label={viewing?.id === r.id ? '증빙 닫기' : '비공개 증빙 보기'}
                  disabled={locked}
                  onPress={() =>
                    void act(async () => {
                      if (viewing?.id === r.id) {
                        setViewing(undefined);
                        return;
                      }
                      const data = await runAuthenticatedRequest(() =>
                        TripsService.getSubmissionEvidence(expense.tripId, expense.id, r.id),
                      );
                      setViewing({ id: r.id, data: data.evidence });
                    })
                  }
                />
              )}
              {viewing?.id === r.id && (
                <Image
                  accessibilityLabel="제출한 증빙"
                  source={{ uri: 'data:image/jpeg;base64,' + viewing.data }}
                  resizeMode="contain"
                  style={{ height: 240 }}
                />
              )}
              {owner && !review && r.status === 'pending' && r.version === list.version && (
                <>
                  <SubmissionApproval
                    expense={expense}
                    reply={r}
                    participants={participants}
                    disabled={locked}
                    onApprove={(preview) => void act(() => onApprove(buildSubmissionApproval(expense, r, preview)))}
                    onReview={() => onReview(r)}
                  />
                  <InlineAction
                    label="답장 거절"
                    disabled={locked}
                    onPress={() =>
                      void act(async () => {
                        await runAuthenticatedRequest(() =>
                          TripsService.rejectExpenseSubmission(expense.tripId, expense.id, r.id),
                        );
                        await reload();
                      })
                    }
                  />
                </>
              )}
            </View>
          ))}
          {review && <Text>불러온 답장은 지출을 저장할 때 승인돼요.</Text>}
          <InlineAction
            label={review ? '검토 취소하고 다시 불러오기' : '다시 불러오기'}
            disabled={locked}
            onPress={() => void act(reload)}
          />
          {message && <Text accessibilityLiveRegion="polite">{message}</Text>}
        </View>
      )}
    </Card>
  );
}

function SubmissionApproval({
  expense,
  reply,
  participants,
  disabled,
  onApprove,
  onReview,
}: {
  expense: Expense;
  reply: ExpenseSubmission;
  participants: TripParticipantListItem[];
  disabled: boolean;
  onApprove: (preview: NonNullable<ReturnType<typeof previewSubmission>>) => void;
  onReview: () => void;
}) {
  const preview = previewSubmission(expense, reply);
  if (!preview || !expense.payer.participantId)
    return <SecondaryButton label="편집기에서 검토" disabled={disabled} onPress={onReview} />;
  return (
    <>
      {preview.rows.map((row) => {
        const before = expense.splits.find((s) => s.participant.participantId === row.participantId)?.amountMinor ?? 0;
        const name = participants.find((p) => p.participantId === row.participantId)?.displayName ?? '이전 참여자';
        return (
          <Text key={row.participantId}>
            {name} {formatMoney(before, expense.currency)} → {formatMoney(row.amountMinor, expense.currency)}
          </Text>
        );
      })}
      <SecondaryButton label="승인하고 부담액 반영" disabled={disabled} onPress={() => onApprove(preview)} />
    </>
  );
}
