import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Image, View, Text } from 'react-native';
import type { ExpenseReceiptDraft } from '@i-um/api-contract';
import { getStoredAuthUser } from '../auth/client';
import { receiptInbox, reviewHints } from '../trips/receipt-inbox';
import { cancelExpenseReceiptDraft } from '../trips/expense-api';
import { formatMoney } from '../trips/currencies';
import { InlineAction, theme } from '../design';
import { V3Button, V3Label } from './SecondaryScreenRows';
import { ReceiptCandidateReview } from './ReceiptCandidateReview';
import { remainingReceiptCount, type ReceiptCandidate } from '../trips/receipt-candidates';
import type { QuickExpenseViewModel } from '../trips/quick-expense';
import { ReceiptCaptureScanner } from './ReceiptCaptureScanner';
import { receiptPhotoFailureCopy, receiptPhotoInbox, type ReceiptPhoto } from '../trips/receipt-photo-inbox';
import { analyzeReceiptPhoto, captureReceiptPhoto, receiptPhotoFiles } from './receipt-photo-capture';

const photoInbox = (user: string, tripId: string, tripName?: string) =>
  receiptPhotoInbox(AsyncStorage, receiptPhotoFiles, user, tripId, { tripName });

export function ReceiptInbox({
  tripId,
  disabled,
  viewModel,
  tripName,
  expenseDate,
  onReview,
  onDirectInput,
}: {
  tripId: string;
  disabled: boolean;
  tripName: string;
  viewModel: QuickExpenseViewModel;
  expenseDate: string;
  onReview: (draft: ExpenseReceiptDraft) => void;
  onDirectInput: () => void;
}) {
  const [user, setUser] = useState('');
  const [rows, setRows] = useState<ExpenseReceiptDraft[]>([]);
  const [photos, setPhotos] = useState<ReceiptPhoto[]>([]);
  const [candidates, setCandidates] = useState<ReceiptCandidate[]>([]);
  const [scanner, showScanner] = useState(false);
  const [open, toggle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState('');
  const [deleting, select] = useState('');
  useEffect(() => {
    let live = true;
    setUser('');
    setPhotos([]);
    setCandidates([]);
    setRows([]);
    void (async () => {
      const { id } = await getStoredAuthUser();
      const saved = await receiptInbox(AsyncStorage, id, tripId).list();
      const shots = await photoInbox(id, tripId).review();
      if (live) {
        setRows(saved);
        setPhotos(shots.photos);
        setCandidates(shots.candidates);
        setUser(id);
      }
    })().catch(() => {
      if (live) notify('미정리 영수증을 열지 못했어요.');
    });
    return () => {
      live = false;
    };
  }, [tripId]);
  const locked = disabled || busy || !user;
  const confirmed = candidates.filter((c) => c.status === 'confirmed').length;
  async function handle(action: 'add' | 'review' | 'delete', draft: ExpenseReceiptDraft) {
    if (!user || busy) return;
    showScanner(false);
    setBusy(true);
    notify('');
    try {
      const inbox = receiptInbox(AsyncStorage, user, tripId);
      if ((await getStoredAuthUser()).id !== user) throw new Error();
      if (action === 'add') {
        setRows(await inbox.add(draft));
        notify('보관했어요. 아직 장부에 반영되지 않았어요.');
      } else {
        const latest = await inbox.list();
        setRows(latest);
        const found = latest.find((row) => row.id === draft.id);
        if (!found) {
          notify('만료됐거나 이미 옮긴 영수증이에요.');
          return;
        }
        if (action === 'review') {
          onReview(found);
          return;
        }
        await cancelExpenseReceiptDraft(tripId, draft.id);
        setRows(await inbox.remove(draft.id));
        select('');
      }
    } catch {
      notify(action === 'add' ? '보관하지 못했어요. 다시 촬영해 주세요.' : '처리하지 못했어요. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  async function handlePhoto(action: 'capture' | 'submit' | 'delete', photo?: ReceiptPhoto) {
    if (!user || busy) return;
    setBusy(true);
    notify('');
    try {
      if ((await getStoredAuthUser()).id !== user) throw new Error();
      const shots = photoInbox(user, tripId, tripName);
      if (action === 'capture') {
        const shot = await captureReceiptPhoto();
        if (shot.status === 'denied') notify('카메라 권한이 필요해요. 설정에서 허용하거나 직접 입력해 주세요.');
        if (shot.status !== 'captured') return;
        if ((await getStoredAuthUser()).id !== user) throw new Error();
        setPhotos(await shots.add(shot.uri));
        notify('사진을 이 기기에 담았어요. 분석 전이라 장부에는 반영되지 않았어요.');
        return;
      }
      if (action === 'delete' && photo) {
        setPhotos(await shots.remove(photo.id));
        if (photo.draft) await cancelExpenseReceiptDraft(tripId, photo.draft.id).catch(() => undefined);
        select('');
        return;
      }
      const drafts = receiptInbox(AsyncStorage, user, tripId);
      const current = await shots.review();
      const targets = photo
        ? [photo]
        : current.photos.filter((p) => !current.candidates.some((c) => c.photoIds.includes(p.id)));
      let moved = 0;
      let failed = '';
      for (const target of targets) {
        if ((await getStoredAuthUser()).id !== user) throw new Error();
        const result = await shots.submit(
          target.id,
          (p, saveParts) => analyzeReceiptPhoto(tripId, p, saveParts),
          drafts,
        );
        if (result.status === 'submitted') moved += 1;
        if (result.status === 'failed') failed ||= receiptPhotoFailureCopy(result.reason);
      }
      setPhotos(await shots.list());
      setRows(await drafts.list());
      notify(
        [moved ? `${moved}장을 분석해 미정리 영수증으로 옮겼어요.` : '', failed].filter(Boolean).join(' ') ||
          '이미 옮긴 사진이에요.',
      );
    } catch {
      notify(
        action === 'capture' ? '사진을 담지 못했어요. 다시 찍어 주세요.' : '처리하지 못했어요. 다시 시도해 주세요.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: theme.space[2] }}>
      <InlineAction
        label={`미정리 영수증 · ${rows.length + remainingReceiptCount({ photos, candidates })}${confirmed ? ` · 정리 완료 ${confirmed}` : ''}`}
        expanded={open}
        disabled={locked}
        onPress={() => toggle(!open)}
      />
      {open ? (
        <>
          <V3Label>사진만 담으면 이 기기에 보관돼요. 분석을 마친 영수증은 24시간 안에 지출로 저장해 주세요.</V3Label>
          <V3Button tone="pale" label="촬영하고 바로 분석" disabled={locked} onPress={() => showScanner(true)} />
          <V3Button
            tone="pale"
            label="사진만 담기"
            accessibilityHint="인터넷 없이 사진만 이 기기에 담고 나중에 분석해요."
            disabled={locked}
            onPress={() => void handlePhoto('capture')}
          />
          {photos.length ? (
            <>
              <ReceiptCandidateReview
                inbox={photoInbox(user, tripId, tripName)}
                review={{ photos, candidates }}
                user={user}
                tripId={tripId}
                currency={viewModel.currency}
                payers={viewModel.payerOptions}
                date={expenseDate}
                disabled={locked}
                refresh={(state) => {
                  setCandidates(state.candidates);
                  setPhotos(state.photos);
                }}
              />
              <V3Label>기기에 보관한 사진 · {photos.length}</V3Label>
              {photos.filter((p) => !candidates.some((c) => c.photoIds.includes(p.id))).length > 1 ? (
                <InlineAction
                  disabled={locked}
                  label="미연결 사진 모두 분석하기"
                  onPress={() => void handlePhoto('submit')}
                />
              ) : null}
              {photos.map((photo, index) => (
                <View key={photo.id} style={{ flexDirection: 'row', gap: theme.space[3], alignItems: 'center' }}>
                  <Image
                    accessibilityLabel="분석 전 영수증 사진"
                    source={{ uri: photo.uri }}
                    style={{ width: 48, height: 64, borderRadius: theme.radius.md }}
                  />
                  <View style={{ flex: 1, gap: theme.space[1] }}>
                    <V3Label>
                      {[
                        '사진 ' + (index + 1) + ' · ' + new Date(photo.capturedAt).toLocaleString('ko-KR') + ' 촬영',
                        receiptPhotoFailureCopy(photo.failure),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </V3Label>
                    <View style={{ flexDirection: 'row', gap: theme.space[3] }}>
                      {candidates.some((c) => c.photoIds.includes(photo.id)) ? (
                        <V3Label>거래 증빙에 연결됨</V3Label>
                      ) : deleting === photo.id ? (
                        <>
                          <InlineAction disabled={locked} label="삭제 취소" onPress={() => select('')} />
                          <InlineAction
                            disabled={locked}
                            label="사진 삭제 확정"
                            onPress={() => void handlePhoto('delete', photo)}
                          />
                        </>
                      ) : (
                        <>
                          <InlineAction
                            disabled={locked || photo.failure === 'inactive'}
                            label={photo.failure === 'pending' ? '다시 확인' : photo.failure ? '다시 분석' : '분석하기'}
                            onPress={() => void handlePhoto('submit', photo)}
                          />
                          <InlineAction disabled={locked} label="삭제" onPress={() => select(photo.id)} />
                        </>
                      )}
                    </View>
                  </View>
                </View>
              ))}
            </>
          ) : null}
          {rows.map((draft) => {
            const e = draft.extraction;
            const money =
              e.currency && e.totalAmountMinor != null ? formatMoney(e.totalAmountMinor, e.currency) : '금액 확인';
            return (
              <View key={draft.id} style={{ gap: theme.space[1] }}>
                <Text style={{ fontFamily: theme.font.family.semibold, color: theme.color.textStrong }}>
                  {e.merchantName || e.expenseTitle || '영수증'} · {money}
                </Text>
                <V3Label>
                  {[
                    e.expenseDate,
                    ...reviewHints(draft, rows),
                    new Date(draft.expiresAt).toLocaleString('ko-KR') + ' 만료',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </V3Label>
                <View style={{ flexDirection: 'row', gap: theme.space[3] }}>
                  {deleting === draft.id ? (
                    <>
                      <InlineAction disabled={locked} label="삭제 취소" onPress={() => select('')} />
                      <InlineAction
                        disabled={locked}
                        label="영수증 삭제 확정"
                        onPress={() => void handle('delete', draft)}
                      />
                    </>
                  ) : (
                    <>
                      <InlineAction
                        disabled={locked}
                        label="지출 초안으로 옮기기"
                        onPress={() => void handle('review', draft)}
                      />
                      <InlineAction disabled={locked} label="삭제" onPress={() => select(draft.id)} />
                    </>
                  )}
                </View>
              </View>
            );
          })}
        </>
      ) : null}
      {message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}
      {scanner ? (
        <ReceiptCaptureScanner
          visible
          tripId={tripId}
          onClose={() => showScanner(false)}
          onDirectInput={() => {
            showScanner(false);
            onDirectInput();
          }}
          onDraftCreated={(draft) => void handle('add', draft)}
        />
      ) : null}
    </View>
  );
}
