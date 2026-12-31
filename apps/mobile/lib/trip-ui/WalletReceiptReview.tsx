import { useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import type { SupportedCurrency, TripPlaceSummary } from '@i-um/api-contract';
import { isValidDate } from '../trips/date';
import { createManualTripPlace } from '../trips/expense-api';
import { parseAmountMinor } from '../trips/quick-expense';
import type { WalletReceipt } from '../trips/wallet-capture';
import { BottomSheet } from './BottomSheet';
import { V3Button, V3Label, V3ListRow, V3Title } from './SecondaryScreenRows';
import { v3Text } from './V3Flat';

export type ReviewedReceipt = WalletReceipt & {
  amount: string;
  date: string;
  currency: SupportedCurrency;
  address: string;
};

export function WalletReceiptReview({
  initial,
  places,
  tripId,
  onClose,
  onConfirm,
}: {
  initial: ReviewedReceipt;
  places: TripPlaceSummary[];
  tripId: string;
  onClose: () => void;
  onConfirm: (value: ReviewedReceipt) => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const creating = useRef(false);
  function confirm() {
    const parsed = parseAmountMinor(value.amount, value.currency);
    if (!parsed.ok) return setError(parsed.message);
    if (!isValidDate(value.date)) return setError('결제일을 YYYY-MM-DD 형식으로 입력해주세요.');
    onConfirm({ ...value, amount: value.amount.trim().replaceAll(',', '') });
  }
  async function register() {
    if (creating.current) return;
    creating.current = true;
    setBusy(true);
    try {
      const { place } = await createManualTripPlace(tripId, {
        name: value.name.trim(),
        address: value.address.trim(),
        placeType: 'etc',
      });
      setValue({ ...value, name: place.name, address: place.address, tripPlaceId: place.id });
      setError('');
    } catch {
      setError('여행 장소를 등록하지 못했어요. 장소 이름만으로도 기록할 수 있어요.');
    } finally {
      creating.current = false;
      setBusy(false);
    }
  }
  return (
    <BottomSheet
      visible
      flat
      scrollable
      onClose={() => {
        if (!creating.current) onClose();
      }}
      footer={<V3Button disabled={busy} label="확인하고 첨부" onPress={confirm} />}
    >
      <V3Title>영수증 확인</V3Title>
      {(['amount', 'date', 'name', 'address'] as const).map((field) => {
        const label = {
          amount: `금액 (${value.currency})`,
          date: '결제일 (YYYY-MM-DD)',
          name: '장소 이름',
          address: '장소 주소 (선택)',
        }[field];
        return (
          <View key={field}>
            <V3Label>{label}</V3Label>
            <TextInput
              accessibilityLabel={label}
              editable={!busy}
              value={value[field]}
              keyboardType={field === 'amount' ? 'decimal-pad' : 'default'}
              style={[v3Text.caption, { minHeight: 48, fontSize: 17 }]}
              onChangeText={(text) =>
                setValue({
                  ...value,
                  [field]: text,
                  ...((field === 'name' || field === 'address') && { tripPlaceId: null }),
                })
              }
            />
          </View>
        );
      })}
      {places.map((place) => (
        <V3ListRow
          key={place.id}
          disabled={busy}
          label={place.name}
          caption={place.address}
          trailing={value.tripPlaceId === place.id ? '선택됨' : '선택'}
          onPress={() => setValue({ ...value, name: place.name, address: place.address, tripPlaceId: place.id })}
        />
      ))}
      {value.tripPlaceId ? (
        <Text style={v3Text.caption}>여행 장소에 연결해요.</Text>
      ) : (
        <V3ListRow
          disabled={busy || !value.name.trim() || !value.address.trim()}
          label="새 여행 장소로 등록"
          caption="등록을 건너뛰면 장소 이름만 기록해요."
          onPress={() => void register()}
        />
      )}
      {error ? (
        <Text accessibilityLiveRegion="polite" style={v3Text.caption}>
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}
