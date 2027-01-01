import { useEffect, useState } from 'react';
import { Image, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { DayExpenseListItem, ListTripExpensesResponse } from '@i-um/api-contract';
import { ChitIcon } from '../design/ChitIcon';
import { theme } from '../design';
import { listTripExpenses, getDayExpense, getTripExpense, openExpenseReceipt } from '../trips/expense-api';
import { groupPlaceMemories, loadMemoryDetail } from '../trips/map-memories';
import { formatMoney } from '../trips/quick-expense';
import { DayChips, type DayChip } from './DayChips';
import { V3Title, V3Button, V3Card, V3ListRow, V3CenterText } from './SecondaryScreenRows';

type Props = { tripId: string; days: DayChip[]; closeLabel?: string; onClose: () => void };
export function MapMemories({ tripId, days, onClose, closeLabel = '지도로 돌아가기' }: Props) {
  const [response, setResponse] = useState<ListTripExpensesResponse | null>();
  const [attempt, retry] = useState(0);
  const [day, setDay] = useState('all');
  const [place, selectPlace] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setResponse(undefined);
    void listTripExpenses(tripId).then(
      (data) => {
        if (active) setResponse(data);
      },
      () => {
        if (active) setResponse(null);
      },
    );
    return () => {
      active = false;
    };
  }, [tripId, attempt]);
  const rows = response
    ? [
        ...response.days.filter((d) => day === 'all' || day === 'day:' + d.tripDayId).flatMap((d) => d.expenses),
        ...(day === 'all' || day === 'other' ? response.tripExpenses : []),
      ]
    : [];
  const groups = groupPlaceMemories(rows);
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.root}>
        <V3Title>장소별 기록</V3Title>
        <View>
          <DayChips
            edgePadding={0}
            days={[
              { id: 'all', label: '전체' },
              ...days,
              ...(response?.tripExpenses.length ? [{ id: 'other', label: '일차 미지정' }] : []),
            ]}
            selectedDayId={day}
            onSelectDay={(id) => {
              setDay(id);
              selectPlace(null);
            }}
          />
        </View>
        <ScrollView contentContainerStyle={styles.list}>
          {response === undefined ? (
            <V3CenterText>장부를 불러오고 있어요</V3CenterText>
          ) : response === null ? (
            <V3Button tone="pale" label="장부 다시 불러오기" onPress={() => retry((x) => x + 1)} />
          ) : !groups.length ? (
            <V3CenterText>장소에 연결된 지출이 없어요</V3CenterText>
          ) : null}
          {groups.map((g) => (
            <V3Card key={g.key}>
              <V3ListRow
                label={g.name}
                caption={g.address || '주소 정보 없음'}
                trailing={[...g.totals].map(([c, n]) => formatMoney(n, c)).join(' · ')}
                disclosure={place === g.key ? 'collapse' : 'expand'}
                onPress={() => selectPlace(place === g.key ? null : g.key)}
              />
              {place === g.key ? g.expenses.map((e) => <MemoryExpense key={e.id} tripId={tripId} expense={e} />) : null}
            </V3Card>
          ))}
        </ScrollView>
        <V3Button label={closeLabel} onPress={onClose} />
      </SafeAreaView>
    </Modal>
  );
}

function MemoryExpense({ tripId, expense }: { tripId: string; expense: DayExpenseListItem }) {
  const [expanded, toggle] = useState(false);
  const [memo, setMemo] = useState<string>();
  const [image, setImage] = useState<string | null>();
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    let active = true;
    setMemo(undefined);
    void loadMemoryDetail(
      tripId,
      { id: expense.id, tripDayId: expense.tripDayId },
      { getDayExpense, getTripExpense },
    ).then(
      ({ expense }) => {
        if (active) setMemo(expense.memo?.trim() || '메모 없음');
      },
      () => {
        if (active) setMemo('메모를 불러오지 못했어요. 다시 열어주세요.');
      },
    );
    return () => {
      active = false;
    };
  }, [expanded, expense.id, expense.tripDayId, tripId]);
  async function showReceipt() {
    setLoading(true);
    try {
      const data = await openExpenseReceipt(tripId, expense.id);
      setImage(data.url);
    } catch {
      setImage(null);
    } finally {
      setLoading(false);
    }
  }
  return (
    <View>
      <V3ListRow
        label={expense.displayTitle}
        caption={[expense.expenseDate, expense.receipt.exists ? '영수증 있음' : '메모 보기'].join(' · ')}
        trailing={formatMoney(expense.amountMinor, expense.currency)}
        disclosure={expanded ? 'collapse' : 'expand'}
        onPress={() => toggle(!expanded)}
      />
      {expanded ? (
        <>
          <V3CenterText>{memo ?? '메모를 불러오고 있어요'}</V3CenterText>
          {expense.receipt.exists ? (
            image ? (
              <Image
                accessibilityLabel="영수증"
                style={styles.image}
                resizeMode="contain"
                source={{ uri: image, cache: 'reload' }}
                onError={() => setImage(null)}
              />
            ) : (
              <V3Button
                tone="pale"
                icon={<ChitIcon name="receipt" />}
                label={image === null ? '영수증 다시 불러오기' : '영수증 보기'}
                loading={loading}
                onPress={() => void showReceipt()}
              />
            )
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20, backgroundColor: theme.color.v3.canvas },
  list: { gap: 12, paddingVertical: 16 },
  image: { height: 360, width: '100%' },
});
