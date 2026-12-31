import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Wallet } from 'lucide-react-native';
import { theme } from '../design';
import { useWalletSwipe } from './useWalletSwipe';

export function TripWalletHandle({ onOpen }: { onOpen: () => void }) {
  const handlers = useWalletSwipe(onOpen);
  return (
    <View style={styles.target} {...handlers}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="여행 지갑 열기"
        accessibilityHint="누르거나 위로 밀어 지출을 기록해요"
        onPress={onOpen}
        style={styles.hit}
      >
        <View accessible={false} style={styles.crest}>
          <Svg pointerEvents="none" width={88} height={28} viewBox="0 0 88 28" style={StyleSheet.absoluteFill}>
            <Path
              d="M1 28C16 28 18 2 34 2h20c16 0 18 26 33 26"
              fill={theme.color.surface}
              stroke={theme.color.borderDefault}
            />
          </Svg>
          <Wallet size={19} strokeWidth={1.8} color={theme.color.textBody} />
        </View>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  target: { alignSelf: 'center', width: 88, height: 48 },
  hit: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  crest: { width: 88, height: 28, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 1 },
});
