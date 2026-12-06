import { useCallback, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MeetingsService, type MeetingListItem } from '@i-um/api-contract';
import { TripCreationForm } from '../../app/trips/new';
import { runAuthenticatedRequest } from '../auth/client';
import { theme, PrimaryButton, SecondaryButton } from '../design';
import { createEvent, getMeeting } from '../trips/meeting-api';
import { buildCreateOutingEventRequest, validateOutingEventForm, type OutingEventForm } from '../trips/outing-event';
import { localDateString } from '../trips/status';
export type SheetLaunch = { type: 'choose' | 'group' | 'groups'; meeting?: MeetingListItem };
export function CreationSheet({
  launch,
  meetings,
  onClose,
  onCreated,
}: {
  launch: SheetLaunch;
  meetings: MeetingListItem[];
  onClose: () => void;
  onCreated: (albumKey?: string) => void;
}) {
  const [screen, setScreen] = useState<SheetLaunch['type'] | 'trip' | 'outing'>(launch.type),
    [meeting, setMeeting] = useState(launch.meeting);
  const [name, setName] = useState(''),
    [description, setDescription] = useState(''),
    [date, setDate] = useState(localDateString),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const dirty = useRef(false),
    locked = useRef(false);
  const embeddedState = useCallback((edited: boolean, saving: boolean) => {
    dirty.current = edited;
    locked.current = saving;
  }, []);
  const { height } = useWindowDimensions(),
    insets = useSafeAreaInsets();
  const close = () => {
    if (locked.current) return;
    if (!dirty.current) {
      onClose();
      return;
    }
    Alert.alert('작성 중인 내용을 닫을까요?', '닫으면 입력한 내용이 사라져요.', [
      { text: '계속 작성', style: 'cancel' },
      { text: '버리고 닫기', style: 'destructive', onPress: onClose },
    ]);
  };
  const handle = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && g.dy > Math.abs(g.dx),
    onPanResponderRelease: (_, g) => {
      if (g.dy > 42) close();
    },
  });
  const change = (setter: (s: string) => void) => (text: string) => {
    dirty.current = true;
    setError('');
    setter(text);
  };
  const submit = async () => {
    if (locked.current) return;
    setError('');
    locked.current = true;
    setBusy(true);
    try {
      if (screen === 'group') {
        await runAuthenticatedRequest(() =>
          MeetingsService.createMeeting({
            name: name.trim(),
            ...(description.trim() ? { description: description.trim() } : {}),
          }),
        );
        onCreated();
        return;
      }
      const members = meeting ? (await getMeeting(meeting.id)).members : [];
      const form: OutingEventForm = {
        title: name,
        date,
        meetingContext: meeting ? { mode: 'existing', meetingId: meeting.id } : { mode: 'one_off' },
        ...(meeting ? { participantMemberIds: members.map((m) => m.id) } : {}),
      };
      const invalid = validateOutingEventForm(form, members, null);
      if (invalid || date < localDateString()) {
        setError(invalid ?? '오늘 이후 날짜를 선택해주세요.');
        return;
      }
      const result = await createEvent(buildCreateOutingEventRequest(form));
      onCreated(`outing-${result.event.id}`);
    } catch {
      setError('만들지 못했어요. 입력 내용을 확인한 뒤 다시 시도해주세요.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  return (
    <Modal transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView
        style={styles.root}
        enabled={!(Platform.OS === 'ios' && screen === 'trip')}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.scrim} accessibilityLabel="닫기" onPress={close} />
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            { maxHeight: height - insets.top - 12, paddingBottom: Math.max(insets.bottom, 12) },
            screen === 'trip' && { height: height - insets.top - 12 },
          ]}
        >
          <View style={styles.handle} {...handle.panHandlers}>
            <View style={styles.line} />
          </View>
          <View style={styles.head}>
            <Text accessibilityRole="header" style={styles.title}>
              {screen === 'group'
                ? '모임 만들기'
                : screen === 'groups'
                  ? '내 모임'
                  : screen === 'outing'
                    ? '약속 만들기'
                    : screen === 'trip'
                      ? '여행 만들기'
                      : '일정 만들기'}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="시트 닫기" onPress={close} style={styles.x}>
              <Text>닫기</Text>
            </Pressable>
          </View>
          {meeting && <Text style={styles.badge}>내 모임 · {meeting.name}</Text>}
          {screen === 'trip' ? (
            <TripCreationForm
              embedded
              meetingId={meeting?.id}
              onState={embeddedState}
              onCreated={(id) => onCreated(`trip-${id}`)}
            />
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={styles.body}>
              {screen === 'choose' ? (
                <>
                  {(
                    [
                      {
                        kind: 'outing',
                        label: '약속',
                        hint: '식사, 전시처럼 가볍게 만날 때',
                        color: theme.color.chit.choicePeach,
                      },
                      {
                        kind: 'trip',
                        label: '여행',
                        hint: '목적지와 기간을 정해 떠날 때',
                        color: theme.color.chit.choiceSage,
                      },
                    ] as const
                  ).map((choice) => (
                    <Pressable
                      key={choice.kind}
                      accessibilityRole="button"
                      accessibilityLabel={`${choice.label}, ${choice.hint}`}
                      onPress={() => setScreen(choice.kind)}
                      style={({ pressed }) => [
                        styles.choice,
                        { backgroundColor: choice.color, opacity: pressed ? 0.8 : 1 },
                      ]}
                    >
                      <Text style={{ fontSize: 18, fontWeight: '700', color: theme.color.textStrong }}>
                        {choice.label}
                      </Text>
                      <Text style={{ fontSize: 13, color: theme.color.textBody }}>{choice.hint}</Text>
                    </Pressable>
                  ))}
                  {meeting && (
                    <SecondaryButton
                      label="모임 상세 보기"
                      onPress={() => {
                        onClose();
                        router.push(`/meetings/${meeting.id}`);
                      }}
                    />
                  )}
                </>
              ) : screen === 'groups' ? (
                meetings.map((m) => (
                  <SecondaryButton
                    key={m.id}
                    label={m.name}
                    onPress={() => {
                      setMeeting(m);
                      setScreen('choose');
                    }}
                  />
                ))
              ) : (
                <>
                  <Text>{screen === 'group' ? '모임 이름' : '약속 이름'}</Text>
                  <TextInput
                    accessibilityLabel={screen === 'group' ? '모임 이름' : '약속 이름'}
                    style={styles.input}
                    editable={!busy}
                    value={name}
                    maxLength={80}
                    onChangeText={change(setName)}
                    placeholder={screen === 'group' ? '토요일 산책 모임' : '연남동 저녁'}
                  />
                  {screen === 'group' ? (
                    <>
                      <Text>설명 (선택)</Text>
                      <TextInput
                        accessibilityLabel="모임 설명 (선택)"
                        multiline
                        maxLength={200}
                        editable={!busy}
                        style={[styles.input, { minHeight: 76, textAlignVertical: 'top' }]}
                        value={description}
                        onChangeText={change(setDescription)}
                        placeholder="어떤 모임인지 알려주세요."
                      />
                    </>
                  ) : (
                    <>
                      <Text>약속 날짜</Text>
                      <TextInput
                        accessibilityLabel="약속 날짜"
                        style={styles.input}
                        editable={!busy}
                        value={date}
                        onChangeText={change(setDate)}
                        placeholder="YYYY-MM-DD"
                      />
                    </>
                  )}
                  {error ? <Text accessibilityRole="alert">{error}</Text> : null}
                  <PrimaryButton
                    disabled={!name.trim() || busy}
                    loading={busy}
                    label={screen === 'group' ? '모임 만들기' : '약속 만들기'}
                    onPress={() => void submit()}
                  />
                </>
              )}
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,.32)' },
  sheet: { backgroundColor: theme.color.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20 },
  title: { fontSize: theme.font.size.headline, fontWeight: '700' },
  x: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  badge: { paddingHorizontal: 20, color: theme.color.textMuted },
  handle: { height: 28, alignItems: 'center', justifyContent: 'center' },
  line: { height: 4, width: 40, borderRadius: 3, backgroundColor: theme.color.borderStrong },
  body: { padding: 20, gap: 8 },
  choice: {
    gap: 3,
    borderWidth: 1,
    borderRadius: 15,
    borderColor: theme.color.chit.choiceBorder,
    paddingVertical: 14,
    paddingHorizontal: 17,
  },
  input: {
    minHeight: 44,
    padding: 10,
    borderColor: theme.color.borderDefault,
    borderWidth: 1,
    borderRadius: 10,
    backgroundColor: theme.color.surface,
  },
});
