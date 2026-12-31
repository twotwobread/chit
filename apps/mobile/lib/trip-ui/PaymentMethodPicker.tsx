import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { Check, ChevronDown } from 'lucide-react-native';
import type { PaymentMethod } from '@i-um/api-contract';

import { theme } from '../design';
import { InteractiveSurface } from '../design/foundation/interactive-surface';
import { paymentMethodLabels } from '../trips/payment-method';
import { BottomSheet } from './BottomSheet';

const choices = [undefined, 'cash', 'card', 'pay'] as const;

export function PaymentMethodPicker({
  value,
  onChange,
  disabled,
  allowUnspecified = true,
}: {
  value?: PaymentMethod;
  onChange: (value: PaymentMethod | undefined) => void;
  disabled: boolean;
  allowUnspecified?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const label = value ? paymentMethodLabels[value] : '미지정';
  return (
    <>
      <InteractiveSurface
        accessibilityLabel={`결제수단, ${label}, 변경`}
        expanded={open}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <Text style={styles.label}>결제수단</Text>
        <Text style={styles.value}>{label}</Text>
        <ChevronDown color={theme.color.v3.muted} size={16} />
      </InteractiveSurface>
      <BottomSheet flat scrollable visible={open} onClose={() => setOpen(false)}>
        <Text accessibilityRole="header" style={styles.title}>
          결제수단 선택
        </Text>
        {choices
          .filter((choice) => choice || allowUnspecified)
          .map((choice) => {
            const selected = choice === value;
            const optionLabel = choice ? paymentMethodLabels[choice] : '미지정';
            return (
              <InteractiveSurface
                key={optionLabel}
                accessibilityRole="radio"
                accessibilityLabel={optionLabel}
                checked={selected}
                disabled={disabled}
                onPress={() => {
                  onChange(choice);
                  setOpen(false);
                }}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <Text style={styles.label}>{optionLabel}</Text>
                {selected && <Check size={20} color={theme.color.v3.button.primary} />}
              </InteractiveSurface>
            );
          })}
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.space[3], paddingVertical: theme.space[3] },
  pressed: { backgroundColor: theme.color.v3.canvas },
  label: { flex: 1, color: theme.color.v3.ink, fontFamily: theme.font.family.regular, fontSize: theme.font.size.body },
  value: {
    color: theme.color.v3.button.primary,
    fontFamily: theme.font.family.semibold,
    fontSize: theme.font.size.body,
  },
  title: { fontFamily: theme.font.family.display, color: theme.color.v3.ink, fontSize: theme.font.size.title },
});
