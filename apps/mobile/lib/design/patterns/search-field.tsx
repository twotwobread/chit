import type { ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Search } from 'lucide-react-native';
import { theme } from '../theme';

export function SearchField({
  onSubmit,
  submitLabel,
  canSubmit = true,
  background,
  trailing,
  ...input
}: Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'onFocus'
  | 'onBlur'
  | 'accessibilityLabel'
  | 'placeholder'
  | 'accessibilityHint'
  | 'maxLength'
  | 'editable'
  | 'autoFocus'
> & { onSubmit: () => void; submitLabel: string; canSubmit?: boolean; background?: ReactNode; trailing?: ReactNode }) {
  const submit = () => {
    if (canSubmit) onSubmit();
  };
  return (
    <View style={styles.row}>
      {background}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={submitLabel}
        disabled={!canSubmit}
        style={styles.icon}
        onPress={submit}
      >
        <Search size={20} color={theme.color.textBody} />
      </Pressable>
      <TextInput
        {...input}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        onSubmitEditing={submit}
        style={styles.input}
        placeholderTextColor={theme.color.textMuted}
      />
      {trailing}
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    flexGrow: 1,
    flexShrink: 1,
    overflow: 'hidden',
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: theme.radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.color.borderStrong,
    paddingRight: theme.space[5],
  },
  icon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    color: theme.color.textStrong,
    fontSize: theme.font.size.body,
    paddingVertical: 0,
  },
});
