import { ScrollView } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SecondaryButton, theme } from '../lib/design';
import { SettlementInbox } from '../lib/home-ui/SettlementInbox';
export default function SettlementRequests() {
  const { direction } = useLocalSearchParams<{ direction?: string }>();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.color.bg }}>
      <ScrollView contentContainerStyle={{ padding: theme.space[5], gap: theme.space[4] }}>
        <SecondaryButton label="홈으로" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <SettlementInbox full initialSending={direction !== 'receive'} />
      </ScrollView>
    </SafeAreaView>
  );
}
