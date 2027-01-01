import { ItemResponse } from './ItemResponse';
import { useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { type SupportedCurrency } from '@i-um/api-contract';

import { InlineAction, PrimaryButton, SecondaryButton, TextInputField, theme } from '../design';
import { isZeroDecimalCurrency } from '../trips/currencies';
import { buildItemSharesPreview, createItemShareRow, type ItemShareRow } from '../trips/item-shares';
import { formatMoney } from '../trips/quick-expense';

export type ItemSharesProps = {
  currency: SupportedCurrency;
  participants: { participantId: string; displayName: string }[];
  disabled: boolean;
  sourceInput: string;
  initial?: ItemShareRow[];
  onApply: (amounts: Record<string, string>, items: ItemShareRow[]) => void;
};

export function ItemShares({ currency, participants, disabled, sourceInput, initial, onApply }: ItemSharesProps) {
  const nextKey = useRef((initial?.length ?? 0) + 1);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ItemShareRow[]>(() =>
    initial?.length ? initial.map((row, i) => ({ ...row, key: 'item-' + i })) : [createItemShareRow('item-0')],
  );
  if (!participants.length) return null;

  const preview = buildItemSharesPreview({ currency, participants, sourceInput, rows });
  const updateRow = (key: string, patch: (row: ItemShareRow) => ItemShareRow) =>
    setRows((current) => current.map((row) => (row.key === key ? patch(row) : row)));
  const addRow = () => {
    const key = `item-${nextKey.current++}`;
    setRows((current) => [...current, createItemShareRow(key)]);
  };
  const removeRow = (key: string) =>
    setRows((current) => (current.length > 1 ? current.filter((row) => row.key !== key) : [createItemShareRow(key)]));

  return (
    <View style={styles.container}>
      <InlineAction
        disabled={disabled}
        expanded={open}
        label={open ? '품목별 나누기 접기' : '품목별로 개인 금액 계산하기'}
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <View style={styles.body}>
          <Text style={styles.helper}>품목 가격을 산 수량만큼 나눠 개인 금액을 계산해요.</Text>
          {rows.map((row, rowIndex) => (
            <View key={row.key} style={styles.itemCard}>
              <View style={styles.itemHeader}>
                <TextInputField
                  accessibilityLabel={`품목 ${rowIndex + 1} 이름`}
                  containerStyle={styles.flex}
                  disabled={disabled}
                  label={`품목 ${rowIndex + 1}`}
                  placeholder="예: 맥주"
                  value={row.name}
                  onChangeText={(name) => updateRow(row.key, (current) => ({ ...current, name }))}
                />
                <TextInputField
                  accessibilityLabel={`품목 ${rowIndex + 1} 가격 ${currency}`}
                  containerStyle={styles.flex}
                  disabled={disabled}
                  keyboardType={isZeroDecimalCurrency(currency) ? 'number-pad' : 'decimal-pad'}
                  label={`가격 (${currency})`}
                  placeholder="0"
                  value={row.priceInput}
                  onChangeText={(priceInput) => updateRow(row.key, (current) => ({ ...current, priceInput }))}
                />
              </View>
              {participants.map(({ participantId, displayName }) => (
                <View key={participantId} style={styles.quantityRow}>
                  <Text style={styles.name}>{displayName}</Text>
                  <TextInput
                    accessibilityLabel={`${displayName} 품목 ${rowIndex + 1} 수량`}
                    editable={!disabled}
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor={theme.color.textFaint}
                    style={styles.quantityInput}
                    value={row.quantities[participantId] ?? ''}
                    onChangeText={(value) =>
                      updateRow(row.key, (current) => ({
                        ...current,
                        quantities: { ...current.quantities, [participantId]: value },
                      }))
                    }
                  />
                </View>
              ))}
              <InlineAction
                accessibilityLabel={`품목 ${rowIndex + 1} 삭제`}
                disabled={disabled}
                label="품목 삭제"
                tone="danger"
                onPress={() => removeRow(row.key)}
              />
            </View>
          ))}
          <SecondaryButton disabled={disabled} label="품목 추가" onPress={addRow} />
          <ItemResponse
            names={rows.map((r) => r.name)}
            participants={participants}
            disabled={disabled}
            onApply={(id, counts) =>
              setRows((current) =>
                current.map((row, i) => ({ ...row, quantities: { ...row.quantities, [id]: counts[i] } })),
              )
            }
          />
          {preview.ok ? (
            <View style={styles.preview}>
              <Text style={styles.label}>개인 금액 미리보기</Text>
              {preview.totals.map(({ participantId, displayName, amountMinor }) => (
                <View key={participantId} style={styles.previewRow}>
                  <Text style={styles.name}>{displayName}</Text>
                  <Text style={styles.amount}>{formatMoney(amountMinor, currency)}</Text>
                </View>
              ))}
              <Text style={styles.helper}>
                품목 합계 {formatMoney(preview.itemizedMinor, currency)} / 영수증 총액{' '}
                {formatMoney(preview.receiptMinor, currency)}
              </Text>
            </View>
          ) : (
            <Text style={styles.error}>{preview.error}</Text>
          )}
          <PrimaryButton
            disabled={disabled || !preview.ok}
            label="개인 금액에 적용"
            onPress={() => {
              if (disabled || !preview.ok) return;
              onApply(preview.amounts, rows);
              setOpen(false);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  amount: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontWeight: theme.font.weight.bold,
  },
  body: { gap: theme.space[3] },
  container: { gap: theme.space[3] },
  error: {
    color: theme.color.danger,
    fontFamily: theme.font.family.semibold,
    fontSize: theme.font.size.label,
    fontWeight: theme.font.weight.semibold,
  },
  flex: { flex: 1 },
  helper: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.label,
  },
  itemCard: {
    borderColor: theme.color.borderSubtle,
    borderRadius: theme.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    gap: theme.space[2],
    padding: theme.space[3],
  },
  itemHeader: { flexDirection: 'row', gap: theme.space[3] },
  label: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.label,
    fontWeight: theme.font.weight.bold,
  },
  name: {
    color: theme.color.textBody,
    flex: 1,
    fontFamily: theme.font.family.semibold,
    fontWeight: theme.font.weight.semibold,
  },
  preview: {
    backgroundColor: theme.color.surface,
    borderRadius: theme.radius.md,
    gap: theme.space[2],
    padding: theme.space[3],
  },
  previewRow: { alignItems: 'center', flexDirection: 'row', gap: theme.space[3] },
  quantityInput: {
    backgroundColor: theme.color.surfaceSunken,
    borderRadius: theme.radius.md,
    color: theme.color.textStrong,
    fontFamily: theme.font.family.regular,
    minWidth: 72,
    paddingHorizontal: theme.space[3],
    paddingVertical: theme.space[2],
    textAlign: 'right',
  },
  quantityRow: { alignItems: 'center', flexDirection: 'row', gap: theme.space[3] },
});
