import { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { SupportedCurrency } from '@i-um/api-contract';
import { getStoredAuthUser } from '../auth/client';
import { emptyRates, pools, quoteWon, rateKey, readRates, type Rates } from '../trips/won-cost';
import { formatMoney, isZeroDecimalCurrency } from '../trips/currencies';
import { ChoiceChip, InlineAction, TextInputField, theme } from '../design';
import { BottomSheet } from './BottomSheet';
import { V3Title, V3Button, V3Label } from './SecondaryScreenRows';

const labels = { cash: '내 현금', fund: '공금', card: '여행카드' };
const reasons = { charge: '실제 청구액', pool: '환전 원가 가중평균', rate: '여행 기준 환율' };
type Props = {
  tripId: string;
  currency: SupportedCurrency;
  amount: string;
  disabled: boolean;
  onApply: (value: string, basis: keyof typeof reasons) => void;
};

export function WonCost(props: Props) {
  const [open, setOpen] = useState(false);
  if (props.currency === 'KRW') return null;
  return (
    <>
      <InlineAction label="원화로 계산" disabled={props.disabled} onPress={() => setOpen(true)} />
      {open ? <WonEditor key={props.tripId + props.currency} {...props} close={() => setOpen(false)} /> : null}
    </>
  );
}

function WonEditor({ tripId, currency, amount, disabled, onApply, close }: Props & { close: () => void }) {
  const [pool, select] = useState<(typeof pools)[number]>('cash');
  const [charge, setCharge] = useState('');
  const [plan, setPlan] = useState<Rates>(emptyRates);
  const [owner, setOwner] = useState('');
  const [notice, setNotice] = useState('불러오는 중…');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      const { id } = await getStoredAuthUser();
      const stored = readRates(await SecureStore.getItemAsync(rateKey(id, tripId, currency)), currency);
      if (active) {
        setPlan(stored);
        setOwner(id);
        setNotice('');
      }
    })().catch(() => {
      if (active) setNotice('기기에 저장한 환전 내역을 불러오지 못했어요.');
    });
    return () => {
      active = false;
    };
  }, [tripId, currency]);
  const rows = plan[pool];
  const locked = !owner || busy || disabled;
  const quote = quoteWon(currency, amount, pool, plan, charge);
  function change(next: Rates) {
    setPlan(next);
    setNotice('변경한 기준은 이 지출에만 적용돼요. 다음에도 쓰려면 저장해 주세요.');
  }
  async function save() {
    if (locked) return;
    setBusy(true);
    try {
      const raw = JSON.stringify(plan);
      readRates(raw, currency);
      if (raw.length > 1800) {
        setNotice('저장 공간이 부족해요. 환전 내역을 합쳐 주세요.');
        return;
      }
      if ((await getStoredAuthUser()).id !== owner) throw new Error();
      await SecureStore.setItemAsync(rateKey(owner, tripId, currency), raw);
      setNotice('이 기기에 저장했어요. 기존 지출과 지갑 잔액은 그대로예요.');
    } catch {
      setNotice('저장하지 못했어요. 모든 지갑의 금액과 기준 환율을 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <BottomSheet visible scrollable onClose={close}>
      <View style={{ gap: theme.space[4] }}>
        <V3Title>원화로 계산</V3Title>
        <V3Label>
          {amount} {currency}
        </V3Label>
        <TextInputField
          label="실제 청구액(원)"
          placeholder="알고 있다면 입력"
          keyboardType="number-pad"
          value={charge}
          onChangeText={setCharge}
          disabled={locked}
        />
        {!charge ? (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] }}>
              {pools.map((p) => (
                <ChoiceChip
                  key={p}
                  label={labels[p]}
                  selected={pool === p}
                  onPress={() => select(p)}
                  disabled={locked}
                />
              ))}
            </View>
            {rows.map((row, i) => (
              <View key={i} style={{ gap: theme.space[2] }}>
                <TextInputField
                  label={`환전 ${i + 1} · 받은 금액 (${currency})`}
                  keyboardType={isZeroDecimalCurrency(currency) ? 'number-pad' : 'decimal-pad'}
                  disabled={locked}
                  value={row.foreign}
                  onChangeText={(foreign) =>
                    change({ ...plan, [pool]: rows.map((r, j) => (i === j ? { ...r, foreign } : r)) })
                  }
                />
                <TextInputField
                  label={`환전 ${i + 1} · 낸 금액 (원)`}
                  keyboardType="number-pad"
                  disabled={locked}
                  value={row.won}
                  onChangeText={(won) => change({ ...plan, [pool]: rows.map((r, j) => (i === j ? { ...r, won } : r)) })}
                />
                <InlineAction
                  label={`환전 ${i + 1} 지우기`}
                  disabled={locked}
                  onPress={() => change({ ...plan, [pool]: rows.filter((_, j) => j !== i) })}
                />
              </View>
            ))}
            <InlineAction
              label="환전 내역 추가"
              disabled={locked}
              onPress={() => change({ ...plan, [pool]: [...rows, { foreign: '', won: '' }] })}
            />
            {!rows.length ? (
              <TextInputField
                label={`여행 기준 환율 · 1 ${currency}당 원`}
                keyboardType="decimal-pad"
                value={plan.rate}
                onChangeText={(rate) => change({ ...plan, rate })}
                disabled={locked}
              />
            ) : null}
            <V3Button
              tone="pale"
              label="이 여행의 환전 기준을 기기에 저장"
              disabled={locked}
              onPress={() => void save()}
            />
          </>
        ) : null}
        {notice ? (
          <Text accessibilityLiveRegion="polite" style={{ color: theme.color.textBody }}>
            {notice}
          </Text>
        ) : null}
        {quote ? (
          <>
            <V3Label>{reasons[quote.basis]}</V3Label>
            <V3Title>{formatMoney(quote.won, 'KRW')}</V3Title>
            <V3Label>지출에는 원화 금액만 저장돼요.</V3Label>
          </>
        ) : (
          <V3Label>외화 금액과 환산 기준을 확인해 주세요.</V3Label>
        )}
        <V3Button
          label="지출 금액에 적용"
          disabled={!quote || locked}
          onPress={() => {
            if (quote && !locked) {
              onApply(String(quote.won), quote.basis);
              close();
            }
          }}
        />
      </View>
    </BottomSheet>
  );
}
