import { StyleSheet, Text, View } from 'react-native';
import { ArrowRight } from 'lucide-react-native';

import { AmountText, Avatar, theme } from '../design';
import { formatAmountText } from '../design/components/amount-text';

export type TransferRowProps = {
  fromName: string;
  toName: string;
  amount: number;
  currency?: 'KRW' | 'JPY' | string;
  fromColor?: string;
  toColor?: string;
};

export function TransferRow({ amount, currency = 'JPY', fromColor, fromName, toColor, toName }: TransferRowProps) {
  const amountLabel = formatAmountText({ currency, value: amount });
  return (
    <View accessible accessibilityLabel={`${fromName}님이 ${toName}님에게 ${amountLabel} 보내요.`} style={styles.row}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.visualContent}>
        <View style={styles.names}>
          <Avatar color={fromColor} name={fromName} size={32} />
          <Text accessibilityLabel={fromName} numberOfLines={2} style={styles.name}>
            {fromName}
          </Text>
          <ArrowRight color={theme.color.textMuted} size={18} strokeWidth={2.4} />
          <Text accessibilityLabel={toName} numberOfLines={2} style={styles.name}>
            {toName}
          </Text>
          <Avatar color={toColor} name={toName} size={32} />
        </View>
        <View style={styles.amount}>
          <AmountText currency={currency} size="lg" value={amount} style={styles.amountText} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  visualContent: {
    gap: theme.space[3],
    width: '100%',
  },
  amount: {
    alignItems: 'flex-end',
    width: '100%',
  },
  amountText: {
    flexShrink: 1,
    textAlign: 'right',
    maxWidth: '100%',
  },
  name: {
    color: theme.color.textBody,
    fontFamily: theme.font.family.semibold,
    fontSize: theme.font.size.body,
    fontWeight: theme.font.weight.semibold,
    lineHeight: theme.font.size.body * theme.font.leading.snug,
    flex: 1,
    flexShrink: 1,
  },
  names: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: theme.space[2],
  },
  row: {
    alignItems: 'center',
    backgroundColor: theme.color.surface,
    borderColor: theme.color.borderSubtle,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    gap: theme.space[3],
    paddingHorizontal: theme.space[4],
    paddingVertical: theme.space[4],
    ...theme.shadow.sm,
  },
});
