import { Pressable, Text, View } from 'react-native';
import { theme } from '../design';

export function HomeCreateButton({
  label,
  onPress,
  compact = false,
}: {
  label: string;
  onPress: () => void;
  compact?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        alignSelf: 'flex-start',
        minHeight: theme.layout.tapMin,
        justifyContent: 'center',
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <View
        style={{
          borderRadius: compact ? 10 : 12,
          paddingHorizontal: compact ? 12 : 16,
          minHeight: compact ? 34 : 44,
          justifyContent: 'center',
          backgroundColor: theme.color.shellHighest,
        }}
      >
        <Text style={{ color: theme.color.surface, fontWeight: '700', fontSize: compact ? 13 : 14 }}>＋ {label}</Text>
      </View>
    </Pressable>
  );
}
