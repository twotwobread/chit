import type { PressableProps } from 'react-native';
import { Plus } from 'lucide-react-native';

import { FloatingActionButton, theme } from '../design';
import type { TripRootFabLayout } from '../trips/trip-root-fab-layout';

export function TripRootFab({
  accessibilityHint,
  accessibilityLabel,
  layout,
  onPress,
  tone = 'ink',
}: {
  accessibilityHint: string;
  accessibilityLabel: string;
  layout: TripRootFabLayout['fab'];
  tone?: 'ink' | 'coral';
  onPress: PressableProps['onPress'];
}) {
  return (
    <FloatingActionButton
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={layout}
      tone={tone}
    >
      <Plus color={tone === 'coral' ? theme.color.onActionPrimary : theme.color.uiAccent} size={30} strokeWidth={2.8} />
    </FloatingActionButton>
  );
}
