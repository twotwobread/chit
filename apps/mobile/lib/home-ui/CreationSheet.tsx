import { useCallback, useEffect, useRef, useState } from 'react';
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
import { getStoredSession } from '../auth/session';
import { theme, PrimaryButton, SecondaryButton } from '../design';
import { createEvent, getMeeting } from '../trips/meeting-api';
import { buildCreateOutingEventRequest, validateOutingEventForm, type OutingEventForm } from '../trips/outing-event';
import {
  failOutingSelection,
  outingSelectionError,
  outingSelectionRows,
  outingSelectionSubmitIds,
  resolveOutingSelection,
  startOutingSelection,
  toggleOutingSelection,
  type OutingSelectionState,
} from '../trips/outing-selection';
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
  const [selection, setSelection] = useState<OutingSelectionState | null>(null),
    selectionRef = useRef<OutingSelectionState | null>(null);
  const dirty = useRef(false),
    locked = useRef(false);
  const updateSelection = useCallback((next: OutingSelectionState | null) => {
    selectionRef.current = next;
    setSelection(next);
  }, []);
  const loadSelection = useCallback(
    (meetingId: string) => {
      const request = startOutingSelection(meetingId, selectionRef.current);
      updateSelection(request);
      Promise.all([getMeeting(meetingId), getStoredSession()]).then(
        ([detail, session]) => {
          const current = selectionRef.current;
          if (current) {
            updateSelection(
              resolveOutingSelection(current, request.requestId, meetingId, detail.members, session?.user.id),
            );
          }
        },
        () => {
          const current = selectionRef.current;
          if (current) updateSelection(failOutingSelection(current, request.requestId));
        },
      );
    },
    [updateSelection],
  );
  const outingMeetingId = screen === 'outing' ? meeting?.id : undefined;
  useEffect(() => {
    if (outingMeetingId) loadSelection(outingMeetingId);
    else updateSelection(null);
  }, [outingMeetingId, loadSelection, updateSelection]);
  const toggleMember = (memberId: string) => {
    const current = selectionRef.current;
    if (locked.current || !current) return;
    dirty.current = true;
    setError('');
    updateSelection(toggleOutingSelection(current, memberId));
  };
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
      const current = meeting ? selectionRef.current : null;
      const ready = current?.status === 'ready' && current.meetingId === meeting?.id ? current : null;
      const participantMemberIds = ready ? outingSelectionSubmitIds(ready) : null;
      if (meeting && !participantMemberIds) {
        setError(
          (current && outingSelectionError(current)) ?? '참여자를 불러오는 중이에요. 잠시 후 다시 시도해주세요.',
        );
        return;
      }
      const form: OutingEventForm = {
        title: name,
        date,
        meetingContext: meeting ? { mode: 'existing', meetingId: meeting.id } : { mode: 'one_off' },
        ...(participantMemberIds ? { participantMemberIds } : {}),
      };
      const invalid = validateOutingEventForm(form, ready?.members ?? [], ready?.currentUserId ?? null);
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
                  {screen === 'outing' && meeting && selection ? (
                    <View style={styles.attendees}>
                      <Text accessibilityRole="header">참여자</Text>
                      {selection.status === 'loading' ? (
                        <Text accessibilityLiveRegion="polite" style={styles.muted}>
                          참여자를 불러오는 중이에요.
                        </Text>
                      ) : selection.status === 'error' ? (
                        <>
                          <Text accessibilityRole="alert">{selection.message}</Text>
                          <SecondaryButton
                            label="참여자 다시 불러오기"
                            disabled={busy}
                            onPress={() => loadSelection(meeting.id)}
                          />
                        </>
                      ) : (
                        <>
                          <Text style={styles.muted}>
                            {`${selection.members.length}명 중 ${selection.selectedMemberIds.length}명 선택 · 나는 항상 포함돼요`}
                          </Text>
                          {outingSelectionRows(selection).map((row) => (
                            <Pressable
                              key={row.memberId}
                              accessibilityRole="checkbox"
                              accessibilityLabel={`${row.displayName}, ${row.roleLabel}${row.isCurrentUser ? ', 나, 항상 포함' : ''}`}
                              accessibilityState={{ checked: row.selected, disabled: row.disabled || busy }}
                              disabled={row.disabled || busy}
                              onPress={() => toggleMember(row.memberId)}
                              style={({ pressed }) => [
                                styles.attendee,
                                row.selected && styles.attendeeOn,
                                { opacity: pressed ? 0.8 : 1 },
                              ]}
                            >
                              <Text style={styles.attendeeName}>
                                {row.isCurrentUser ? `${row.displayName} (나)` : row.displayName}
                              </Text>
                              <Text style={styles.muted}>{`${row.roleLabel} · ${row.selected ? '참여' : '불참'}`}</Text>
                            </Pressable>
                          ))}
                        </>
                      )}
                    </View>
                  ) : null}
                  {error ? <Text accessibilityRole="alert">{error}</Text> : null}
                  <PrimaryButton
                    disabled={
                      !name.trim() ||
                      busy ||
                      (screen === 'outing' && !!meeting && (!selection || !outingSelectionSubmitIds(selection)))
                    }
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
  attendees: { gap: 8, paddingVertical: 4 },
  muted: { color: theme.color.textMuted },
  attendee: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 10,
    borderColor: theme.color.borderDefault,
    backgroundColor: theme.color.surface,
  },
  attendeeOn: { borderColor: theme.color.primary, backgroundColor: theme.color.primarySoft },
  attendeeName: { flexShrink: 1, fontWeight: '600', color: theme.color.textStrong },
  input: {
    minHeight: 44,
    padding: 10,
    borderColor: theme.color.borderDefault,
    borderWidth: 1,
    borderRadius: 10,
    backgroundColor: theme.color.surface,
  },
});
