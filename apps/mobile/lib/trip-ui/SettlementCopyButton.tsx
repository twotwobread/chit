import { useState } from 'react';
import { Text } from 'react-native';
import * as Clipboard from 'expo-clipboard';

import { theme } from '../design';
import { V3Button } from './SecondaryScreenRows';

export function SettlementCopyButton({ disabled, message }: { disabled: boolean; message: string | null }) {
  const [feedback, setFeedback] = useState('');
  const copy = async () => {
    if (!message || disabled) return;
    try {
      const saved = await Clipboard.setStringAsync(message);
      setFeedback(saved ? '정산 요약을 복사했어요.' : '복사하지 못했어요. 다시 시도해 주세요.');
    } catch {
      setFeedback('복사하지 못했어요. 다시 시도해 주세요.');
    }
  };
  return (
    <>
      <V3Button disabled={disabled} label="정산 요약 복사" onPress={() => void copy()} tone="plain" />
      {feedback ? (
        <Text
          accessibilityLiveRegion="polite"
          style={{ color: theme.color.v3.ink, fontFamily: theme.font.family.regular }}
        >
          {feedback}
        </Text>
      ) : null}
    </>
  );
}
