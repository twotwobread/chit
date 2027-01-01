import { useCallback, useRef, useState } from 'react';
import { Alert, AppState, Text, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { router, useFocusEffect } from 'expo-router';

import { getStoredAuthUser } from '../auth/client';
import { theme } from '../design';
import { offlineQuickExpenseStore as store } from '../trips/offline-quick-expense-async-storage';
import type { FullExpenseDraftScope, OfflineQuickExpenseQueueItem } from '../trips/offline-quick-expense-store';
import { formatMoney, type QuickExpenseReturnTo } from '../trips/quick-expense';
import { syncFullExpenses } from '../trips/sync-full-expense';
import { BottomSheet } from './BottomSheet';
import { V3ListRow, V3SectionHeader } from './SecondaryScreenRows';

type Item = OfflineQuickExpenseQueueItem;

function statusLabel(item: Item) {
  if (item.deliveryUncertain) return '장부 확인 필요';
  if (item.status === 'failed') return '저장 실패';
  return item.status === 'syncing' ? '저장 중' : '저장 대기';
}

export function FullExpenseRecovery({
  tripId,
  returnTo,
  onSynced,
}: {
  tripId: string;
  returnTo: QuickExpenseReturnTo;
  onSynced: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<FullExpenseDraftScope | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [selectedId, select] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const focus = useRef(0);
  const selected = items.find((item) => item.id === selectedId);

  const refresh = useCallback(
    async (sync: boolean, itemId?: string) => {
      const version = focus.current;
      try {
        const user = await getStoredAuthUser().catch(() => null);
        if (version !== focus.current) return;
        if (!user) {
          setDraft(null);
          setItems([]);
          return;
        }
        const read = async () => {
          const [rows, scope] = await Promise.all([
            store.listQueue(tripId, user.id),
            store.latestFullDraftScope(user.id, tripId, returnTo),
          ]);
          if (version === focus.current) {
            setItems(rows);
            setDraft(scope);
          }
          return rows;
        };
        const before = await read();
        if (!before.length || !sync || version !== focus.current) return;
        const result = await syncFullExpenses(tripId, user.id, itemId);
        if (version !== focus.current) return;
        const after = await read();
        if (result.syncedCount > 0) {
          setMessage(`지출 ${result.syncedCount}건을 장부에 저장했어요.`);
        }
        // A different focused screen can flush the same queue before this worker runs.
        if (result.syncedCount || before.some((row) => !after.some((current) => current.id === row.id)))
          await onSynced();
      } catch {
        if (version === focus.current) setMessage('저장 상태를 확인하지 못했어요. 다시 시도해주세요.');
      }
    },
    [tripId, returnTo, onSynced],
  );

  useFocusEffect(
    useCallback(() => {
      void refresh(true);
      const unsubscribe = NetInfo.addEventListener((state) => {
        if (state.isConnected && state.isInternetReachable !== false) void refresh(true);
      });
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') void refresh(true);
      });
      return () => {
        focus.current++;
        unsubscribe();
        subscription.remove();
        setDraft(null);
        select(null);
        setItems([]);
        setMessage('');
      };
    }, [refresh]),
  );

  const remove = (item: Item) => {
    Alert.alert('기기에 보관한 지출을 삭제할까요?', '서버 장부에 반영된 내역은 유지돼요.', [
      { text: '취소', style: 'cancel' },
      {
        text: '삭제',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            if ((await getStoredAuthUser())?.id === item.ownerUserId) await store.deleteFailed(item);
            select(null);
            await refresh(false);
          })().catch(() => setMessage('삭제하지 못했어요. 다시 시도해주세요.'));
        },
      },
    ]);
  };

  if (!items.length && !message && !draft) return null;
  return (
    <View style={{ backgroundColor: theme.color.v3.canvas }}>
      {draft && (
        <V3ListRow
          label="작성 중인 지출"
          trailing="이어서 입력"
          disclosure="navigate"
          onPress={() =>
            router.push({
              pathname: '/trips/[tripId]/days/[date]/expenses/quick',
              params: {
                tripId,
                date: draft.tripDayId,
                returnTo,
                ...(draft.itemId && { itemId: draft.itemId }),
                ...(draft.returnDayId && { returnDayId: draft.returnDayId }),
              },
            })
          }
        />
      )}
      {items.length > 0 && <V3SectionHeader title="기기에 보관한 지출" />}
      {items.map((item) => (
        <V3ListRow
          key={item.id}
          label={item.request.title || item.request.memo || '지출'}
          trailing={formatMoney(item.request.amountMinor, item.request.currency ?? 'KRW')}
          caption={statusLabel(item)}
          onPress={() => select(item.id)}
          disclosure="expand"
        />
      ))}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={{ fontFamily: theme.font.family.regular }}>
          {message}
        </Text>
      ) : null}
      {selected && (
        <BottomSheet flat visible onClose={() => select(null)} scrollable>
          <Text
            accessibilityRole="header"
            style={{ fontFamily: theme.font.family.display, fontSize: 22, color: theme.color.v3.button.primary }}
          >
            {statusLabel(selected)}
          </Text>
          <Text style={{ fontFamily: theme.font.family.regular }}>
            {selected.deliveryUncertain
              ? selected.lastError
              : selected.status === 'failed'
                ? '지출 내용을 확인하고 다시 저장해주세요.'
                : '네트워크와 로그인이 복구되면 장부에 반영돼요.'}
          </Text>
          {!selected.deliveryUncertain && selected.status !== 'syncing' && (
            <V3ListRow
              label="다시 시도"
              onPress={() => {
                select(null);
                void refresh(true, selected.id);
              }}
            />
          )}
          {selected.status === 'failed' && !selected.deliveryUncertain && (
            <V3ListRow
              label="수정하기"
              onPress={() => {
                select(null);
                router.push({
                  pathname: '/trips/[tripId]/days/[date]/expenses/quick',
                  params: {
                    tripId,
                    date: selected.fullEntry?.scope.tripDayId ?? selected.tripDayId,
                    returnTo,
                    recoveryId: selected.id,
                  },
                });
              }}
            />
          )}
          {selected.status === 'failed' && <V3ListRow label="기기에서 삭제" onPress={() => remove(selected)} />}
        </BottomSheet>
      )}
    </View>
  );
}
