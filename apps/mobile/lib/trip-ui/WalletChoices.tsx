import { Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from '../design';

export function WalletChoices<T extends string>({
  label,
  options,
  selected,
  onChange,
  disabled = false,
}: {
  label: string;
  options: readonly T[];
  selected: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <View accessibilityLabel={label} accessibilityRole="radiogroup" style={styles.row}>
      {options.map((option) => (
        <Pressable
          key={option}
          accessibilityLabel={`${label} ${option}`}
          accessibilityRole="radio"
          accessibilityState={{ checked: selected === option, disabled }}
          disabled={disabled}
          onPress={() => onChange(option)}
          style={({ pressed }) => [styles.choice, selected === option && styles.selected, pressed && styles.pressed]}
        >
          <Text style={[styles.label, selected === option && styles.selectedLabel]}>{option}</Text>
        </Pressable>
      ))}
    </View>
  );
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  choice: {
    minHeight: theme.layout.tapMin,
    minWidth: theme.layout.tapMin,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  selected: { backgroundColor: theme.color.v3.canvas },
  label: { fontFamily: theme.font.family.regular, color: theme.color.v3.muted },
  selectedLabel: { fontFamily: theme.font.family.bold, color: theme.color.v3.button.primary },
  pressed: { opacity: 0.7 },
});
