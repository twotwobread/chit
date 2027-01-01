import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SupportedCurrency } from '@i-um/api-contract';

import { theme } from '../design';
import { currencyOptionLabel, supportedCurrencies } from '../trips/currencies';
import { BottomSheet } from './BottomSheet';
import { V3Title } from './SecondaryScreenRows';
import { V3SheetRow } from './V3Flat';

type ChoiceProps = {
  currency: SupportedCurrency;
  disabled: boolean;
  onSelectCurrency: (currency: SupportedCurrency) => void;
};

export function CurrencyField({ label, ...props }: ChoiceProps & { label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <V3SheetRow
        label={label}
        caption={currencyOptionLabel(props.currency)}
        disabled={props.disabled}
        expanded={open}
        onPress={() => setOpen(true)}
      />
      <ExpenseCurrencyPickerSheet
        {...props}
        visible={open}
        onClose={() => setOpen(false)}
        onSelectCurrency={(currency) => {
          props.onSelectCurrency(currency);
          setOpen(false);
        }}
      />
    </>
  );
}

export function ExpenseCurrencyPickerSheet({
  currency,
  disabled,
  onSelectCurrency,
  visible,
  onClose,
}: ChoiceProps & { visible: boolean; onClose: () => void }) {
  return (
    <BottomSheet flat scrollable visible={visible} onClose={onClose}>
      <V3Title>통화 선택</V3Title>
      <View accessibilityRole="radiogroup" accessibilityLabel="지출 통화">
        {supportedCurrencies.map((option) => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityLabel={currencyOptionLabel(option)}
            accessibilityState={{ checked: currency === option, disabled }}
            disabled={disabled}
            onPress={() => onSelectCurrency(option)}
            style={styles.row}
          >
            <Text style={styles.label}>{currencyOptionLabel(option)}</Text>
            {currency === option && <Text style={styles.selected}>선택됨</Text>}
          </Pressable>
        ))}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: theme.layout.tapMin },
  label: { flexShrink: 1, color: theme.color.v3.ink, fontFamily: theme.font.family.semibold, fontSize: 16 },
  selected: { color: theme.color.v3.button.primary, fontFamily: theme.font.family.bold },
});
