import { ScrollView } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../lib/design';
import { dockClearance } from '../lib/navigation/floating-dock-layout';
import { SettlementInbox } from '../lib/home-ui/SettlementInbox';
import { V3_SCREEN_PADDING } from '../lib/trip-ui/SecondaryScreenRows';
export default function SettlementRequests() {
  const { direction } = useLocalSearchParams<{ direction?: string }>();
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: theme.color.v3.canvas }}>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: V3_SCREEN_PADDING,
          paddingTop: 20,
          paddingBottom: dockClearance(insets.bottom),
        }}
      >
        <SettlementInbox initialSending={direction !== 'receive'} />
      </ScrollView>
    </SafeAreaView>
  );
}
