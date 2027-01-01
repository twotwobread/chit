import { useState } from 'react';
import { Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { ChoiceChip, InlineAction, TextInputField, theme } from '../design';
import { buildQuantityPrompt, readQuantityReply } from '../trips/item-response';
import { V3Button } from './SecondaryScreenRows';

export function ItemResponse({
  names,
  participants,
  disabled,
  onApply,
}: {
  names: string[];
  participants: { participantId: string; displayName: string }[];
  disabled: boolean;
  onApply: (id: string, counts: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [id, select] = useState('');
  const [text, write] = useState('');
  const [message, notify] = useState('');
  const prompt = buildQuantityPrompt(names);
  const counts = readQuantityReply(names, text);
  const who = participants.find((p) => p.participantId === id);
  async function copy() {
    if (!prompt || disabled) return;
    try {
      notify((await Clipboard.setStringAsync(prompt)) ? '품목명과 수량 양식을 복사했어요.' : '복사하지 못했어요.');
    } catch {
      notify('복사하지 못했어요.');
    }
  }
  return (
    <View style={{ gap: theme.space[2] }}>
      <InlineAction disabled={disabled} expanded={open} label="친구에게 수량 묻기" onPress={() => setOpen(!open)} />
      {open &&
        (!prompt ? (
          <Text>모든 품목에 서로 다른 이름을 붙여 주세요.</Text>
        ) : (
          <>
            <Text>이 양식을 보내고 친구가 숫자만 바꿔 답하면 아래에 붙여넣으세요.</Text>
            <Text selectable>{prompt}</Text>
            <V3Button label="수량 양식 복사" tone="pale" disabled={disabled} onPress={() => void copy()} />
            {message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] }}>
              {participants.map((p, i) => (
                <ChoiceChip
                  key={p.participantId}
                  label={
                    participants.filter((q) => q.displayName === p.displayName).length > 1
                      ? `${p.displayName} (${i + 1})`
                      : p.displayName
                  }
                  disabled={disabled}
                  selected={p.participantId === id}
                  onPress={() => select(p.participantId)}
                />
              ))}
            </View>
            <TextInputField label="친구의 답장" disabled={disabled} multiline value={text} onChangeText={write} />
            {text && !counts ? <Text>품목마다 이름 = 수량을 한 줄씩 입력해 주세요.</Text> : null}
            {counts && who ? <Text>{names.map((n, i) => n + ' ' + counts[i] + '개').join(' · ')}</Text> : null}
            <V3Button
              label={who ? who.displayName + ' 수량 바꾸기' : '답장한 친구를 선택해 주세요'}
              disabled={disabled || !who || !counts}
              onPress={() => {
                if (!disabled && counts && who) {
                  onApply(id, counts);
                  write('');
                  select('');
                  notify('수량을 반영했어요.');
                }
              }}
            />
          </>
        ))}
    </View>
  );
}
