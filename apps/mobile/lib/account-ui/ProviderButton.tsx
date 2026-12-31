import { Pressable, StyleSheet, Text } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { OAuthProviderConfig } from '../auth/oauth';
import { theme } from '../design';

const marks = {
  apple:
    'M17.05 12.54c.03 3.25 2.85 4.33 2.88 4.35-.02.08-.45 1.54-1.49 3.04-.9 1.3-1.84 2.59-3.31 2.62-1.44.03-1.9-.85-3.55-.85s-2.16.82-3.52.88c-1.42.05-2.5-1.4-3.41-2.69-1.85-2.65-3.26-7.48-1.36-10.74a5.28 5.28 0 0 1 4.48-2.73c1.4-.03 2.72.94 3.56.94.84 0 2.42-1.16 4.08-.99.7.03 2.66.28 3.92 2.12-.1.06-2.31 1.34-2.28 4.05zM14.34 4.63c.75-.9 1.26-2.15 1.12-3.4-1.08.04-2.39.72-3.17 1.62-.7.79-1.31 2.06-1.15 3.27 1.21.09 2.45-.61 3.2-1.49z',
  kakao:
    'M12 3C5.93 3 1 6.85 1 11.6c0 3.05 2.04 5.73 5.13 7.27l-1.05 3.85c-.09.32.26.57.54.39l4.57-3.02c.59.08 1.19.12 1.81.12 6.07 0 11-3.85 11-8.61S18.07 3 12 3z',
};
export function ProviderButton({
  provider,
  label,
  disabled,
  busy = false,
  onPress,
}: {
  provider: OAuthProviderConfig;
  label: string;
  disabled: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  const { backgroundColor, textColor } = provider.buttonStyle;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor }, pressed && styles.pressed]}
    >
      <Svg accessible={false} width={20} height={20} viewBox="0 0 24 24">
        <Path fill={textColor} d={marks[provider.id]} />
      </Svg>
      <Text style={[styles.label, { color: textColor }]}>{label}</Text>
    </Pressable>
  );
}
const styles = StyleSheet.create({
  button: {
    minHeight: theme.layout.controlH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[3],
    padding: theme.space[4],
    borderRadius: theme.radius.lg,
  },
  label: { flexShrink: 1, fontFamily: theme.font.family.bold, fontWeight: theme.font.weight.bold },
  pressed: { opacity: 0.78 },
});
