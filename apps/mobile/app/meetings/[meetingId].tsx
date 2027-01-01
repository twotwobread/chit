import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@i-um/api-contract';
import KakaoShareLink from 'react-native-kakao-share-link';
import { CalendarDays, CheckCheck, Link2, LogOut, UserRound, Wallet } from 'lucide-react-native';

import { getStoredAuthUser, MobileAuthError } from '../../lib/auth/client';
import { clearStoredSession } from '../../lib/auth/session';
import { ErrorState, ScreenBackground, SkeletonCard, theme } from '../../lib/design';
import {
  IconTile,
  iconTileColor,
  V3_ICON_SIZE,
  V3_SCREEN_PADDING,
  V3Button,
  v3ButtonColor,
  V3Card,
  V3CenterText,
  V3Label,
  V3ListRow,
  V3Poster,
  V3SectionHeader,
  V3Title,
  v3PosterIconColor,
  v3ScrollContentStyle,
} from '../../lib/trip-ui/SecondaryScreenRows';
import { createMeetingInvite, getMeeting, leaveMeeting, removeMeetingMember } from '../../lib/trips/meeting-api';
import {
  buildMeetingDetailViewModel,
  type MeetingDetailEventViewModel,
  type MeetingDetailMemberViewModel,
  type MeetingDetailSettlementTaskViewModel,
  type MeetingDetailViewModel,
} from '../../lib/trips/meeting-detail';
import {
  buildFallbackShareContent,
  buildInviteCopyText,
  buildKakaoInviteTemplate,
  getKakaoShareFailureMessage,
  toInviteViewModel,
  type InviteViewModel,
} from '../../lib/trips/invite';
import { getMySettlementSummary } from '../../lib/trips/settlement-api';
import { localDateString } from '../../lib/trips/status';

type MeetingDetailScreenState =
  | { status: 'loading' }
  | { status: 'error'; title: string; helper: string; retryLabel: string }
  | { status: 'ready'; viewModel: MeetingDetailViewModel };

type MeetingInviteState =
  | { status: 'idle' }
  | { status: 'creating' }
  | { status: 'ready'; viewModel: InviteViewModel }
  | { status: 'error'; message: string };

type BusyAction = 'copy' | 'fallback' | 'kakao' | 'leave' | 'remove' | null;

export default function MeetingDetailScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ meetingId?: string | string[] }>();
  const meetingId = Array.isArray(params.meetingId) ? params.meetingId[0] : params.meetingId;
  const [state, setState] = useState<MeetingDetailScreenState>({ status: 'loading' });
  const [inviteState, setInviteState] = useState<MeetingInviteState>({ status: 'idle' });
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);

  const load = useCallback(async () => {
    if (!meetingId) {
      setState({
        status: 'error',
        title: '모임을 찾을 수 없어요.',
        helper: '홈에서 다시 열어주세요.',
        retryLabel: '홈으로 가기',
      });
      return;
    }

    setState({ status: 'loading' });
    setActionMessage(null);
    try {
      const [currentUser, detail, settlementSummary] = await Promise.all([
        getStoredAuthUser(),
        getMeeting(meetingId),
        getMySettlementSummary(meetingId),
      ]);
      setState({
        status: 'ready',
        viewModel: buildMeetingDetailViewModel({
          detail,
          settlementSummary,
          today: localDateString(),
          currentUserId: currentUser.id,
        }),
      });
    } catch (error) {
      if (await handleAuthError(error)) {
        router.replace('/login');
        return;
      }
      const notFound = error instanceof ApiError && error.status === 404;
      setState({
        status: 'error',
        title: notFound ? '모임을 찾을 수 없어요.' : '모임을 불러올 수 없어요.',
        helper: notFound ? '저장된 모임이 아니거나 접근할 수 없는 모임이에요.' : '잠시 후 다시 시도해주세요.',
        retryLabel: notFound ? '홈으로 가기' : '다시 시도',
      });
    }
  }, [meetingId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const createInvite = useCallback(async () => {
    if (!meetingId) {
      return;
    }
    setInviteState({ status: 'creating' });
    setActionMessage(null);
    try {
      const response = await createMeetingInvite(meetingId);
      setInviteState({ status: 'ready', viewModel: toInviteViewModel(response) });
    } catch (error) {
      if (await handleAuthError(error)) {
        router.replace('/login');
        return;
      }
      setInviteState({ status: 'error', message: '모임 초대 링크를 만들 수 없어요. 잠시 후 다시 시도해주세요.' });
    }
  }, [meetingId]);

  const copyInvite = useCallback(async (inviteUrl: string) => {
    setBusyAction('copy');
    setActionMessage(null);
    try {
      await Clipboard.setStringAsync(buildInviteCopyText(inviteUrl));
      setActionMessage('링크를 복사했어요.');
    } catch {
      setActionMessage('링크를 복사할 수 없어요. 잠시 후 다시 시도해주세요.');
    } finally {
      setBusyAction(null);
    }
  }, []);

  const shareToKakao = useCallback((meetingName: string, inviteUrl: string) => {
    setBusyAction('kakao');
    setActionMessage(null);
    void KakaoShareLink.sendText(buildKakaoInviteTemplate({ title: meetingName, inviteUrl, scope: 'meeting' }))
      .catch(() => setActionMessage(getKakaoShareFailureMessage()))
      .finally(() => setBusyAction(null));
  }, []);

  const shareFallback = useCallback((meetingName: string, inviteUrl: string) => {
    setBusyAction('fallback');
    setActionMessage(null);
    void Share.share(buildFallbackShareContent({ title: meetingName, inviteUrl, scope: 'meeting' }))
      .catch(() => setActionMessage('공유를 열 수 없어요. 링크 복사를 사용해보세요.'))
      .finally(() => setBusyAction(null));
  }, []);

  const removeMember = useCallback(
    async (member: MeetingDetailMemberViewModel) => {
      if (!meetingId) {
        return;
      }
      setBusyAction('remove');
      setActionMessage(null);
      try {
        await removeMeetingMember(meetingId, member.id);
        await load();
        setActionMessage(`${member.displayName}님을 모임에서 내보냈어요.`);
      } catch (error) {
        if (await handleAuthError(error)) {
          router.replace('/login');
          return;
        }
        setActionMessage('멤버를 내보낼 수 없어요. 잠시 후 다시 시도해주세요.');
      } finally {
        setBusyAction(null);
      }
    },
    [load, meetingId],
  );

  const leave = useCallback(async () => {
    if (!meetingId) {
      return;
    }
    setBusyAction('leave');
    setActionMessage(null);
    try {
      await leaveMeeting(meetingId);
      router.replace('/');
    } catch (error) {
      if (await handleAuthError(error)) {
        router.replace('/login');
        return;
      }
      setActionMessage('모임을 나갈 수 없어요. 모임장은 아직 나갈 수 없어요.');
    } finally {
      setBusyAction(null);
    }
  }, [meetingId]);

  return (
    <ScreenBackground style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          v3ScrollContentStyle,
          { paddingBottom: insets.bottom + 24, paddingTop: insets.top + V3_SCREEN_PADDING },
        ]}
        style={styles.scroll}
      >
        <MeetingDetailContent
          actionMessage={actionMessage}
          busyAction={busyAction}
          inviteState={inviteState}
          onCopyInvite={copyInvite}
          onCreateInvite={createInvite}
          onFallbackShare={shareFallback}
          onKakaoShare={shareToKakao}
          onLeaveMeeting={leave}
          onRemoveMember={removeMember}
          onRetry={load}
          state={state}
        />
      </ScrollView>
    </ScreenBackground>
  );
}

type ReadyHandlers = {
  actionMessage: string | null;
  busyAction: BusyAction;
  inviteState: MeetingInviteState;
  onCopyInvite: (inviteUrl: string) => void;
  onCreateInvite: () => void;
  onFallbackShare: (meetingName: string, inviteUrl: string) => void;
  onKakaoShare: (meetingName: string, inviteUrl: string) => void;
  onLeaveMeeting: () => void;
  onRemoveMember: (member: MeetingDetailMemberViewModel) => void;
};

function MeetingDetailContent({
  onRetry,
  state,
  ...handlers
}: ReadyHandlers & { onRetry: () => void; state: MeetingDetailScreenState }) {
  if (state.status === 'loading') {
    return <SkeletonCard body="모임 일정과 멤버를 불러오는 중이에요." title="모임을 불러오고 있어요" />;
  }

  if (state.status === 'error') {
    const action = state.retryLabel === '홈으로 가기' ? () => router.replace('/') : onRetry;
    return <ErrorState action={{ label: state.retryLabel, onPress: action }} body={state.helper} title={state.title} />;
  }

  return <MeetingDetailReady {...handlers} viewModel={state.viewModel} />;
}

function MeetingDetailReady({
  actionMessage,
  busyAction,
  inviteState,
  onCopyInvite,
  onCreateInvite,
  onFallbackShare,
  onKakaoShare,
  onLeaveMeeting,
  onRemoveMember,
  viewModel,
}: ReadyHandlers & { viewModel: MeetingDetailViewModel }) {
  const [nextEvent, ...laterEvents] = viewModel.upcomingEvents;
  return (
    <>
      <V3Label>{`내 모임 · ${viewModel.members.length}명`}</V3Label>
      <V3Title>{viewModel.title}</V3Title>
      {actionMessage ? (
        <Text accessibilityLiveRegion="polite" style={styles.actionMessage}>
          {actionMessage}
        </Text>
      ) : null}

      <V3SectionHeader title="다가오는 일정" />
      {nextEvent ? (
        <>
          <UpcomingEventPoster event={nextEvent} />
          {laterEvents.length > 0 ? <EventList events={laterEvents} /> : null}
        </>
      ) : (
        <V3Card>
          <V3ListRow
            caption="이 모임에 연결된 일정이 생기면 여기에 보여요."
            icon={
              <IconTile tone="mint">
                <CalendarDays color={iconTileColor('mint')} size={V3_ICON_SIZE} strokeWidth={2} />
              </IconTile>
            }
            label="다가오는 일정이 없어요"
          />
        </V3Card>
      )}

      <SettlementSection tasks={viewModel.settlementTasks} />

      <MembersSection
        busyAction={busyAction}
        members={viewModel.members}
        onRemoveMember={onRemoveMember}
        title={`멤버 ${viewModel.members.length}`}
      >
        {viewModel.canCreateInvite ? (
          <MeetingInviteSection
            busyAction={busyAction}
            inviteState={inviteState}
            meetingName={viewModel.title}
            onCopyInvite={onCopyInvite}
            onCreateInvite={onCreateInvite}
            onFallbackShare={onFallbackShare}
            onKakaoShare={onKakaoShare}
          />
        ) : null}
      </MembersSection>

      <PastEventsSection events={viewModel.pastEvents} />

      {viewModel.canLeaveMeeting ? (
        <V3Button
          disabled={busyAction === 'leave'}
          icon={<LogOut color={v3ButtonColor('plain')} size={19} strokeWidth={2} />}
          label="모임 나가기"
          loading={busyAction === 'leave'}
          loadingLabel="모임 나가는 중..."
          onPress={onLeaveMeeting}
          tone="plain"
        />
      ) : null}
    </>
  );
}

function UpcomingEventPoster({ event }: { event: MeetingDetailEventViewModel }) {
  const route = event.route;
  return (
    <V3Poster
      accessibilityLabel={`${event.title}, ${event.scheduleLabel}, ${event.eventTypeLabel} ${event.statusLabel}`}
      caption={event.scheduleLabel}
      icon={<CalendarDays color={v3PosterIconColor} size={40} strokeWidth={1.8} />}
      onPress={route ? () => router.push(route) : undefined}
    >
      {event.title}
    </V3Poster>
  );
}

function EventList({ events }: { events: MeetingDetailEventViewModel[] }) {
  return (
    <V3Card>
      {events.map((event) => {
        const route = event.route;
        return (
          <V3ListRow
            accessibilityLabel={`${event.title}, ${event.scheduleLabel}, ${event.eventTypeLabel} ${event.statusLabel}`}
            caption={`${event.scheduleLabel} · ${event.eventTypeLabel} ${event.statusLabel}`}
            disclosure={route ? 'navigate' : undefined}
            icon={
              <IconTile tone="mint">
                <CalendarDays color={iconTileColor('mint')} size={V3_ICON_SIZE} strokeWidth={2} />
              </IconTile>
            }
            key={event.id}
            label={event.title}
            onPress={route ? () => router.push(route) : undefined}
            trailing={route ? undefined : '준비 중'}
          />
        );
      })}
    </V3Card>
  );
}

/** Past events stay folded under `전체 보기 ›`, as in the approved mock. */
function PastEventsSection({ events }: { events: MeetingDetailEventViewModel[] }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <V3SectionHeader
        action={
          events.length > 0
            ? {
                accessibilityLabel: expanded ? '지난 일정 접기' : `지난 일정 ${events.length}개 전체 보기`,
                label: expanded ? '접기' : '전체 보기 ›',
                onPress: () => setExpanded((value) => !value),
              }
            : undefined
        }
        title="지난 일정"
      />
      {events.length === 0 ? <V3CenterText>지난 일정이 아직 없어요.</V3CenterText> : null}
      {expanded && events.length > 0 ? <EventList events={events} /> : null}
    </>
  );
}

function SettlementSection({ tasks }: { tasks: MeetingDetailSettlementTaskViewModel[] }) {
  return (
    <V3Card>
      {tasks.length === 0 ? (
        <V3ListRow
          icon={
            <IconTile tone="mint">
              <CheckCheck color={iconTileColor('mint')} size={V3_ICON_SIZE} strokeWidth={2} />
            </IconTile>
          }
          label="정산할 일이 없어요"
        />
      ) : (
        tasks.map((task) => (
          <V3ListRow
            accessibilityLabel={`${task.tripName} 정산 보기, ${task.summaryLabels.join(', ')}`}
            caption={[task.dateRangeLabel, ...task.summaryLabels].join(' · ')}
            disclosure="navigate"
            emphasis
            icon={
              <IconTile tone="mint">
                <Wallet color={iconTileColor('mint')} size={V3_ICON_SIZE} strokeWidth={2} />
              </IconTile>
            }
            key={task.tripId}
            label={task.tripName}
            onPress={() => router.push(task.route)}
          />
        ))
      )}
    </V3Card>
  );
}

function MeetingInviteSection({
  busyAction,
  inviteState,
  meetingName,
  onCopyInvite,
  onCreateInvite,
  onFallbackShare,
  onKakaoShare,
}: {
  busyAction: BusyAction;
  inviteState: MeetingInviteState;
  meetingName: string;
  onCopyInvite: (inviteUrl: string) => void;
  onCreateInvite: () => void;
  onFallbackShare: (meetingName: string, inviteUrl: string) => void;
  onKakaoShare: (meetingName: string, inviteUrl: string) => void;
}) {
  const viewModel = inviteState.status === 'ready' ? inviteState.viewModel : null;
  const busy =
    inviteState.status === 'creating' || busyAction === 'copy' || busyAction === 'fallback' || busyAction === 'kakao';
  return (
    <View>
      {inviteState.status === 'error' ? <Text style={styles.errorText}>{inviteState.message}</Text> : null}
      {viewModel ? (
        <View style={styles.inviteResult}>
          <Text style={styles.inviteTitle}>모임 초대 링크</Text>
          <Text style={styles.inviteBody}>
            이 링크를 수락하면 모임 멤버가 되고, 이후 이 모임에 만든 일정에 함께 들어와요.
          </Text>
          <Text numberOfLines={2} selectable style={styles.inviteUrl}>
            {viewModel.inviteUrl}
          </Text>
          <Text style={styles.inviteBody}>{viewModel.expiryLabel}</Text>
          <V3Button
            disabled={busy}
            label={busyAction === 'kakao' ? '카카오톡 여는 중...' : '카카오톡으로 공유'}
            onPress={() => onKakaoShare(meetingName, viewModel.inviteUrl)}
          />
          <V3Button
            disabled={busy}
            label="링크 복사"
            onPress={() => onCopyInvite(viewModel.inviteUrl)}
            style={styles.tightButton}
            tone="pale"
          />
          <V3Button
            disabled={busy}
            label="다른 앱으로 공유"
            onPress={() => onFallbackShare(meetingName, viewModel.inviteUrl)}
            style={styles.tightButton}
            tone="plain"
          />
        </View>
      ) : (
        <V3Button
          accessibilityHint="모임 초대 링크를 만들면 다음 일정도 다시 초대하지 않아도 돼요."
          disabled={busy}
          icon={<Link2 color={v3ButtonColor('pale')} size={19} strokeWidth={2} />}
          label="초대 링크 만들기"
          loading={inviteState.status === 'creating'}
          loadingLabel="초대 링크 만드는 중..."
          onPress={onCreateInvite}
          tone="pale"
        />
      )}
    </View>
  );
}

function MembersSection({
  busyAction,
  children,
  members,
  onRemoveMember,
  title,
}: {
  busyAction: BusyAction;
  children?: ReactNode;
  members: MeetingDetailMemberViewModel[];
  onRemoveMember: (member: MeetingDetailMemberViewModel) => void;
  title: string;
}) {
  return (
    <>
      <V3SectionHeader title={title} />
      <V3Card>
        {members.length === 0 ? (
          <V3ListRow caption="모임 멤버 정보가 아직 없어요." label="멤버를 불러올 수 없어요." />
        ) : (
          members.map((member) => (
            <V3ListRow
              caption={member.isCurrentUser ? `${member.roleLabel} · 나` : member.roleLabel}
              icon={
                <IconTile tone={member.isCurrentUser ? 'coral' : 'blue'}>
                  <UserRound
                    color={iconTileColor(member.isCurrentUser ? 'coral' : 'blue')}
                    size={V3_ICON_SIZE}
                    strokeWidth={2}
                  />
                </IconTile>
              }
              key={member.id}
              label={member.displayName}
              trailing={
                member.canRemove ? (
                  <Pressable
                    accessibilityLabel={`${member.displayName} 멤버 내보내기`}
                    accessibilityRole="button"
                    disabled={busyAction === 'remove'}
                    hitSlop={12}
                    onPress={() => onRemoveMember(member)}
                    style={({ pressed }) => [styles.memberRemoveButton, pressed ? styles.pressed : null]}
                  >
                    <Text style={styles.memberRemoveText}>내보내기</Text>
                  </Pressable>
                ) : undefined
              }
            />
          ))
        )}
        {children}
      </V3Card>
    </>
  );
}

async function handleAuthError(error: unknown): Promise<boolean> {
  if (error instanceof MobileAuthError && (error.code === 'INVALID_REFRESH_TOKEN' || error.code === 'UNAUTHORIZED')) {
    await clearStoredSession();
    return true;
  }
  if (error instanceof ApiError && error.status === 401) {
    await clearStoredSession();
    return true;
  }
  return false;
}

const styles = StyleSheet.create({
  actionMessage: {
    color: theme.color.v3.ink,
    fontFamily: theme.font.family.semibold,
    fontSize: 14,
    fontWeight: theme.font.weight.semibold,
  },
  errorText: {
    color: theme.color.danger,
    fontFamily: theme.font.family.semibold,
    fontSize: 14,
    fontWeight: theme.font.weight.semibold,
    marginTop: 8,
  },
  inviteBody: {
    color: theme.color.v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  inviteResult: {
    gap: 4,
    paddingTop: 8,
  },
  inviteTitle: {
    color: theme.color.v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 16,
    fontWeight: theme.font.weight.bold,
  },
  inviteUrl: {
    color: theme.color.v3.ink,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
  },
  memberRemoveButton: {
    justifyContent: 'center',
    minHeight: theme.layout.tapMin,
  },
  memberRemoveText: {
    color: theme.color.v3.accent,
    fontFamily: theme.font.family.bold,
    fontSize: 14,
    fontWeight: theme.font.weight.bold,
  },
  pressed: {
    opacity: 0.72,
  },
  screen: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  tightButton: {
    marginVertical: 0,
  },
});
