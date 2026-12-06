import { ScrollView } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../lib/design';
import { dockClearance } from '../lib/navigation/floating-dock-layout';
import { SettlementInbox } from '../lib/home-ui/SettlementInbox';
export default function SettlementRequests() {
  const { direction } = useLocalSearchParams<{ direction?: string }>();
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: theme.color.bg }}>
      <ScrollView contentContainerStyle={{ padding: theme.space[4], paddingBottom: dockClearance(insets.bottom) }}>
        <SettlementInbox initialSending={direction !== 'receive'} />
      </ScrollView>
    </SafeAreaView>
  );
}
