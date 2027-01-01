import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import type { ExpenseReceiptDraft } from '@i-um/api-contract';
import { getStoredAuthUser } from '../auth/client';
import { receiptInbox, reviewHints } from '../trips/receipt-inbox';
import { cancelExpenseReceiptDraft } from '../trips/expense-api';
import { formatMoney } from '../trips/currencies';
import { InlineAction, theme } from '../design';
import { V3Button, V3Label } from './SecondaryScreenRows';
import { ReceiptCaptureScanner } from './ReceiptCaptureScanner';

export function ReceiptInbox({
  tripId,
  disabled,
  onReview,
  onDirectInput,
}: {
  tripId: string;
  disabled: boolean;
  onReview: (draft: ExpenseReceiptDraft) => void;
  onDirectInput: () => void;
}) {
  const [user, setUser] = useState('');
  const [rows, setRows] = useState<ExpenseReceiptDraft[]>([]);
  const [scanner, showScanner] = useState(false);
  const [open, toggle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState('');
  const [deleting, select] = useState('');
  useEffect(() => {
    let live = true;
    void (async () => {
      const { id } = await getStoredAuthUser();
      const saved = await receiptInbox(AsyncStorage, id, tripId).list();
      if (live) {
        setRows(saved);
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
  return (
    <View style={{ gap: theme.space[2] }}>
      <InlineAction
        label={`미정리 영수증 · ${rows.length}`}
        expanded={open}
        disabled={locked}
        onPress={() => toggle(!open)}
      />
      {open ? (
        <>
          <V3Label>촬영 후 24시간 안에 이 기기에서 확인해 주세요. 지출로 저장하면 장부에 반영돼요.</V3Label>
          <V3Button tone="pale" label="촬영하고 나중에 정리" disabled={locked} onPress={() => showScanner(true)} />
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
