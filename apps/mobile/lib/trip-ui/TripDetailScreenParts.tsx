import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Coins, Luggage, Pencil, Trash2, UserRound, Users } from 'lucide-react-native';

import { type GetTripDetailResponse, type TripParticipantListItem } from '@i-um/api-contract';

import { apiErrorStatus, isMobileAuthSessionError } from '../auth/errors';
import { theme } from '../design';
import {
  beginTripDelete,
  cancelTripDelete,
  deleteTripFailureState,
  openTripDeleteConfirmation,
  type TripDeleteState,
} from '../trips/delete-flow';
import { formatKoreanDotDateRange } from '../trips/korean-date-label';
import {
  buildPromoteMeetingDefaultName,
  canShowOneOffMeetingPromotion,
  validatePromoteMeetingName,
  type PromoteMeetingState,
} from '../trips/promote-meeting';
import { deleteTrip } from '../trips/trip-api';
import {
  IconTile,
  iconTileColor,
  V3_ICON_SIZE,
  V3Button,
  v3ButtonColor,
  V3Card,
  V3ListRow,
  V3Poster,
  V3SectionHeader,
  v3PosterIconColor,
} from './SecondaryScreenRows';
import { styles } from './TripDetailScreenStyles';

export function TripDetailCard({
  currentUserId,
  detail,
  participants,
  participantsLoadFailed,
  promotionState,
  onPromoteMeeting,
}: {
  currentUserId?: string;
  detail: GetTripDetailResponse;
  participants: TripParticipantListItem[];
  participantsLoadFailed: boolean;
  promotionState: PromoteMeetingState;
  onPromoteMeeting: (meetingName: string) => Promise<void>;
}) {
  const canManage = currentUserId === detail.trip.createdBy;
  const canPromoteOneOffMeeting = canShowOneOffMeetingPromotion(detail, currentUserId);
  const [deleteState, setDeleteState] = useState<TripDeleteState>({ status: 'idle' });
  const deletingRef = useRef(false);
  const periodLabel = formatKoreanDotDateRange(detail.trip.startDate, detail.trip.endDate);

  const confirmDelete = async () => {
    const nextState = beginTripDelete(deleteState);
    if (nextState.status !== 'deleting' || deletingRef.current) {
      return;
    }

    deletingRef.current = true;
    setDeleteState(nextState);
    try {
      await deleteTrip(detail.trip.id);
      router.replace('/mypage');
    } catch (error) {
      if (isMobileAuthSessionError(error)) {
        setDeleteState(deleteTripFailureState(401));
        return;
      }
      const status = apiErrorStatus(error);
      if (typeof status === 'number') {
        setDeleteState(deleteTripFailureState(status));
        return;
      }
      setDeleteState(deleteTripFailureState());
    } finally {
      deletingRef.current = false;
    }
  };

  return (
    <View style={styles.card}>
      <V3Poster
        accessibilityLabel={`${detail.trip.name}, ${periodLabel}`}
        caption={formatKoreanDotDateRange(detail.trip.startDate, detail.trip.endDate)}
        icon={<Luggage color={v3PosterIconColor} size={42} strokeWidth={1.8} />}
      >
        {detail.trip.name}
      </V3Poster>
      <V3Card>
        <V3ListRow
          icon={
            <IconTile tone="gold">
              <Coins color={iconTileColor('gold')} size={V3_ICON_SIZE} strokeWidth={2} />
            </IconTile>
          }
          label="기본 통화"
          trailing={detail.trip.defaultCurrency}
          trailingTone="strong"
        />
      </V3Card>
      <ParticipantSection
        fallbackSummary={detail.participantSummary}
        loadFailed={participantsLoadFailed}
        participants={participants}
      />
      {canPromoteOneOffMeeting || promotionState.status === 'success' ? (
        <PromotionSection detail={detail} onPromoteMeeting={onPromoteMeeting} promotionState={promotionState} />
      ) : null}
      {canManage ? (
        <>
          <V3Card style={styles.manageCard}>
            <V3ListRow
              disclosure="navigate"
              icon={
                <IconTile>
                  <Pencil color={iconTileColor('coral')} size={V3_ICON_SIZE} strokeWidth={2} />
                </IconTile>
              }
              label="여행 정보 수정"
              onPress={() => router.push(`/trips/${detail.trip.id}/edit`)}
            />
            {deleteState.status === 'idle' ? (
              <V3ListRow
                accessibilityHint="모든 참여자에게서 여행이 삭제돼요."
                icon={
                  <IconTile>
                    <Trash2 color={iconTileColor('coral')} size={V3_ICON_SIZE} strokeWidth={2} />
                  </IconTile>
                }
                label="여행 삭제"
                onPress={() => setDeleteState(openTripDeleteConfirmation(deleteState))}
              />
            ) : null}
          </V3Card>
          <Modal
            animationType="fade"
            onRequestClose={() => setDeleteState(cancelTripDelete(deleteState))}
            transparent
            visible={deleteState.status === 'confirming'}
          >
            <View style={styles.modalBackdrop}>
              <View style={styles.modalCard}>
                <Text style={styles.deleteTitle}>여행을 삭제할까요?</Text>
                <Text style={styles.message}>이 여행은 모든 참여자에게서 삭제되고 되돌릴 수 없어요.</Text>
                <View style={styles.actionRow}>
                  <V3Button
                    label="취소"
                    onPress={() => setDeleteState(cancelTripDelete(deleteState))}
                    style={styles.flexButton}
                    tone="plain"
                  />
                  <V3Button label="삭제하기" onPress={() => void confirmDelete()} style={styles.flexButton} />
                </View>
              </View>
            </View>
          </Modal>
          {deleteState.status === 'deleting' ? (
            <V3Card style={styles.dangerPanel}>
              <ActivityIndicator color={theme.color.danger} />
              <Text style={styles.message}>여행을 삭제하는 중...</Text>
            </V3Card>
          ) : null}
          {deleteState.status === 'auth' ? (
            <V3Card style={styles.dangerPanel}>
              <Text style={styles.errorTitle}>{deleteState.message}</Text>
              <V3Button label="로그인하기" onPress={() => router.replace('/login')} />
            </V3Card>
          ) : null}
          {deleteState.status === 'safeFailure' ? (
            <V3Card style={styles.dangerPanel}>
              <Text style={styles.errorTitle}>{deleteState.message}</Text>
              <V3Button label="마이페이지로" onPress={() => router.replace('/mypage')} />
            </V3Card>
          ) : null}
          {deleteState.status === 'error' ? (
            <V3Card style={styles.dangerPanel}>
              <Text style={styles.errorTitle}>{deleteState.message}</Text>
              <V3Button
                label="다시 시도"
                onPress={() => setDeleteState(openTripDeleteConfirmation(deleteState))}
                tone="plain"
              />
            </V3Card>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function PromotionSection({
  detail,
  onPromoteMeeting,
  promotionState,
}: {
  detail: GetTripDetailResponse;
  onPromoteMeeting: (meetingName: string) => Promise<void>;
  promotionState: PromoteMeetingState;
}) {
  const [meetingName, setMeetingName] = useState(() => buildPromoteMeetingDefaultName(detail));
  const [localError, setLocalError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const submitting = promotionState.status === 'submitting';

  const submit = () => {
    const validationMessage = validatePromoteMeetingName(meetingName);
    if (validationMessage) {
      setLocalError(validationMessage);
      return;
    }
    setLocalError(null);
    void onPromoteMeeting(meetingName);
  };

  const feedbackMessage =
    localError ??
    (promotionState.status === 'error' || promotionState.status === 'success' ? promotionState.message : null);
  const feedbackStyle = promotionState.status === 'success' && !localError ? styles.successText : styles.errorText;

  return (
    <>
      <V3SectionHeader title="다음에도 함께한다면" />
      <V3Card style={styles.promotionCard}>
        <Text style={styles.promotionBody}>모임으로 저장하면 다음 일정에도 같은 멤버를 초대할 수 있어요.</Text>
        {formOpen || promotionState.status !== 'idle' ? (
          <View style={styles.promotionForm}>
            <Text style={styles.sectionHelper}>초대 없이 지금 참여자를 그대로 모임 멤버로 남겨요.</Text>
            <TextInput
              accessibilityLabel="모임 이름"
              editable={!submitting && promotionState.status !== 'success'}
              maxLength={80}
              onChangeText={(value) => {
                setMeetingName(value);
                if (localError) {
                  setLocalError(null);
                }
              }}
              placeholder="예: 성수 저녁 모임"
              placeholderTextColor={theme.color.v3.muted}
              style={styles.textInput}
              value={meetingName}
            />
            {feedbackMessage ? <Text style={feedbackStyle}>{feedbackMessage}</Text> : null}
            {promotionState.status === 'success' ? null : (
              <V3Button
                label="모임으로 저장하기"
                loading={submitting}
                loadingLabel="저장하는 중..."
                onPress={submit}
              />
            )}
          </View>
        ) : (
          <V3Button
            icon={<Users color={v3ButtonColor('plain')} size={19} strokeWidth={2} />}
            label="이 멤버로 모임 저장"
            onPress={() => setFormOpen(true)}
            tone="plain"
          />
        )}
      </V3Card>
    </>
  );
}

function ParticipantSection({
  fallbackSummary,
  loadFailed,
  participants,
}: {
  fallbackSummary: GetTripDetailResponse['participantSummary'];
  loadFailed: boolean;
  participants: TripParticipantListItem[];
}) {
  const rows = participants.length > 0 ? participants : fallbackParticipants(fallbackSummary);

  return (
    <>
      <V3SectionHeader title={`참여자 ${fallbackSummary.totalCount}명`} />
      {loadFailed ? (
        <Text style={styles.sectionHelper}>전체 참여자 목록을 불러오지 못해 요약 정보를 보여줘요.</Text>
      ) : null}
      <V3Card>
        {rows.map((participant, index) => (
          <V3ListRow
            icon={
              <IconTile>
                <UserRound color={iconTileColor('coral')} size={V3_ICON_SIZE} strokeWidth={2} />
              </IconTile>
            }
            key={`${participant.participantId}-${index}`}
            label={participant.displayName.trim() || '참여자'}
            trailing={participant.role === 'owner' ? '주최자' : '동행자'}
            trailingTone="accent"
          />
        ))}
      </V3Card>
    </>
  );
}

function fallbackParticipants(summary: GetTripDetailResponse['participantSummary']): TripParticipantListItem[] {
  const previewRows = summary.previewNames.map((name, index) => ({
    displayName: name.trim() || '참여자',
    joinedAt: '',
    participantId: `preview-${index}`,
    userId: `preview-user-${index}`,
    role: 'member' as const,
  }));

  if (summary.overflowCount <= 0) {
    return previewRows;
  }

  return [
    ...previewRows,
    {
      displayName: `외 ${summary.overflowCount}명`,
      joinedAt: '',
      participantId: 'preview-overflow',
      userId: 'preview-user-overflow',
      role: 'member' as const,
    },
  ];
}
