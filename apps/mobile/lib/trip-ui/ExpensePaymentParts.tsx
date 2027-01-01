import { Text, TextInput, View, StyleSheet } from 'react-native';
import type { PaymentMethod, TripParticipantListItem } from '@i-um/api-contract';
import { InlineAction, SecondaryButton, theme } from '../design';
import type { PaymentDraft } from '../trips/expense-payments';
import { PaymentMethodPicker } from './PaymentMethodPicker';

type Props = {
  rows: PaymentDraft[];
  participants: TripParticipantListItem[];
  primary: string | null;
  ownerUserId?: string;
  singleMethod?: PaymentMethod;
  disabled: boolean;
  persisted?: boolean;
  onChange: (rows: PaymentDraft[]) => void;
};

export function ExpensePaymentParts({
  rows,
  participants,
  primary,
  ownerUserId,
  singleMethod,
  disabled,
  persisted,
  onChange,
}: Props) {
  const first = primary ?? participants[0]?.participantId ?? '';
  const empty = (id: string): PaymentDraft => ({ participantId: id, paymentMethod: 'card', amountInput: '' });
  if (!rows.length)
    return (
      <InlineAction
        label="결제자·수단 나누기"
        disabled={disabled || !first}
        onPress={() =>
          onChange([
            { ...empty(first), paymentMethod: singleMethod ?? 'card' },
            empty(participants.find((p) => p.participantId !== first)?.participantId ?? first),
          ])
        }
      />
    );
  const update = (index: number, patch: Partial<PaymentDraft>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.heading}>
        결제분
      </Text>
      {rows.map((row, i) => (
        <View style={styles.row} key={i}>
          <Text style={styles.heading}>
            {i + 1}번째 결제 ·{' '}
            {participants.find((p) => p.participantId === row.participantId)?.displayName ??
              row.displayName ??
              '이전 참여자'}
          </Text>
          <View style={styles.choices}>
            {participants.map((p) => (
              <InlineAction
                disabled={disabled}
                key={p.participantId}
                label={p.displayName + (p.participantId === row.participantId ? ' · 선택됨' : '')}
                onPress={() => update(i, { participantId: p.participantId, walletSource: undefined })}
              />
            ))}
          </View>
          <PaymentMethodPicker
            value={row.paymentMethod}
            disabled={disabled}
            allowUnspecified={false}
            onChange={(paymentMethod) => paymentMethod && update(i, { paymentMethod, walletSource: undefined })}
          />
          <TextInput
            accessibilityLabel={`${i + 1}번째 결제 금액`}
            placeholder="결제 금액"
            keyboardType="decimal-pad"
            value={row.amountInput}
            editable={!disabled}
            onChangeText={(amountInput) => update(i, { amountInput })}
            style={styles.input}
          />
          {row.paymentMethod === 'cash' &&
          participants.some((p) => p.participantId === row.participantId && p.userId === ownerUserId) ? (
            <InlineAction
              disabled={disabled}
              label={row.walletSource === 'personal' ? '내 현금 차감 해제' : '내 현금 지갑에서 차감'}
              onPress={() => update(i, { walletSource: row.walletSource ? undefined : 'personal' })}
            />
          ) : null}
          {rows.length > 2 ? (
            <InlineAction
              disabled={disabled}
              label={`${i + 1}번째 결제 삭제`}
              onPress={() => onChange(rows.filter((_, n) => i !== n))}
            />
          ) : null}
        </View>
      ))}
      {rows.length < 64 && (
        <SecondaryButton disabled={disabled} label="결제분 추가" onPress={() => onChange([...rows, empty(first)])} />
      )}
      <InlineAction
        disabled={disabled}
        label={
          persisted && rows.some((p) => p.walletSource)
            ? '결제분 지갑 차감을 해제하고 단일 결제로 변경'
            : '단일 결제로 돌아가기'
        }
        onPress={() => onChange([])}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  section: { gap: theme.space[3] },
  row: { gap: theme.space[2], paddingVertical: theme.space[2] },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] },
  heading: { color: theme.color.v3.ink, fontFamily: theme.font.family.semibold },
  input: {
    color: theme.color.v3.ink,
    padding: theme.space[2],
    borderBottomWidth: 1,
    borderColor: theme.color.v3.muted,
  },
});
