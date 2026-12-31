import { submitWalletWrite } from '../trips/wallet-persistence';
import { isZeroDecimalCurrency } from '../trips/currencies';
import { useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import type { SupportedCurrency, WalletTransaction } from '@i-um/api-contract';
import { apiErrorStatus } from '../auth/errors';
import { walletWriteUncertain } from '../trips/wallet-api';
import {
  buildTransaction,
  walletActionLabels,
  walletRequestId,
  WalletSubmission,
  type WalletAction,
} from '../trips/wallet-ledger';
import { V3Button, V3Title } from './SecondaryScreenRows';
import { v3Text } from './V3Flat';
import { WalletChoices } from './WalletChoices';

export function WalletTransactionForm({
  action,
  currency,
  tripId,
  userId,
  onDone,
  onCancel,
  onBusy,
}: {
  action: WalletAction;
  currency: SupportedCurrency;
  tripId: string;
  userId: string;
  onDone: () => void;
  onCancel: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const [amount, setAmount] = useState('');
  const [direction, setDirection] = useState<'늘리기' | '줄이기'>('늘리기');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const guard = useRef(new WalletSubmission<WalletTransaction>()).current;
  const running = useRef(false);
  const locked = saving || !!guard.pending;

  async function submit() {
    if (running.current) return;
    if (!guard.pending && !/^\d/.test(amount)) {
      setMessage('0보다 큰 금액을 입력해주세요.');
      return;
    }
    const signedAmount = direction === '줄이기' ? `-${amount}` : amount;
    const body = guard.pending ?? buildTransaction(action, signedAmount, currency, walletRequestId());
    if (!body) {
      setMessage('0보다 큰 금액을 통화 단위에 맞춰 입력해주세요.');
      return;
    }
    running.current = true;
    setSaving(true);
    onBusy(true);
    try {
      if (
        await guard.send(
          body,
          (request) => submitWalletWrite(userId, tripId, { type: 'transaction', body: request }),
          walletWriteUncertain,
        )
      )
        onDone();
    } catch (error) {
      setMessage(
        guard.pending
          ? '반영 여부를 확인할 수 없어요. 같은 요청으로 다시 시도해주세요.'
          : apiErrorStatus(error) === 409
            ? '장부 상태가 바뀌었어요. 지갑을 다시 열어 확인해주세요.'
            : '반영하지 못했어요. 참여 권한과 장부 상태를 확인해주세요.',
      );
    } finally {
      running.current = false;
      setSaving(false);
      onBusy(false);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <V3Title>{walletActionLabels[action]}</V3Title>
      {action === 'adjust' ? (
        <WalletChoices
          label="조정 방향"
          options={['늘리기', '줄이기'] as const}
          selected={direction}
          onChange={setDirection}
          disabled={locked}
        />
      ) : null}
      <Text style={v3Text.caption}>
        {action === 'transfer'
          ? '내 현금에서 빠져나간 금액이 공금에 더해져요.'
          : action === 'adjust'
            ? '현재 잔액에 반영할 차액을 입력해주세요.'
            : '시작 현금이나 외부에서 받은 금액을 입력해주세요.'}
      </Text>
      <Text style={v3Text.caption}>금액 ({currency})</Text>
      <TextInput
        accessibilityLabel={`${walletActionLabels[action]} 금액 ${currency}`}
        editable={!locked}
        keyboardType={isZeroDecimalCurrency(currency) ? 'number-pad' : 'decimal-pad'}
        value={amount}
        placeholder="0"
        maxLength={16}
        onChangeText={(value) => {
          setAmount(value);
          setMessage('');
        }}
        style={[v3Text.h2Num, { minHeight: 48 }]}
      />
      {message ? (
        <Text accessibilityLiveRegion="polite" style={v3Text.caption}>
          {message}
        </Text>
      ) : null}
      <V3Button
        label={guard.pending ? '같은 요청 다시 시도' : walletActionLabels[action]}
        loading={saving}
        onPress={() => void submit()}
      />
      <V3Button
        label={guard.pending ? '잔액 다시 확인' : '돌아가기'}
        disabled={saving}
        onPress={onCancel}
        tone="plain"
      />
    </View>
  );
}
