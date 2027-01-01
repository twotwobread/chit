import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { EventCategory, GetEventResponse } from '@i-um/api-contract';

import {
  ArrowLeft,
  CalendarDays,
  Coffee,
  Heart,
  House,
  Sparkles,
  Users,
  Utensils,
  type LucideIcon,
} from 'lucide-react-native';

import { ErrorState, LoadingState, ScreenBackground, theme } from '../../lib/design';
import {
  IconTile,
  iconTileColor,
  V3_ICON_SIZE,
  V3Button,
  V3Card,
  V3Footer,
  V3Label,
  V3ListRow,
  V3Num,
  V3Poster,
  V3RowGroup,
  V3Title,
  v3PosterIconColor,
  v3PosterTextStyle,
  v3ScrollContentStyle,
} from '../../lib/trip-ui/SecondaryScreenRows';
import { formatKoreanDateLabel, formatKoreanTimeLabel } from '../../lib/trips/korean-date-label';
import { getEvent } from '../../lib/trips/meeting-api';
import { buildOutingDetailViewModel, outingMeetSentence } from '../../lib/trips/outing-event';
import { eventExpensesPath, meetingPath } from '../../lib/trips/routes';

export default function OutingEventDetailScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ eventId?: string }>();
  const eventId = typeof params.eventId === 'string' ? params.eventId : '';
  const [response, setResponse] = useState<GetEventResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!eventId) {
      setLoading(false);
      setError('약속 정보를 찾을 수 없어요.');
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    getEvent(eventId)
      .then((result) => {
        if (active) {
          setResponse(result);
        }
      })
      .catch(() => {
        if (active) {
          setError('약속 정보를 불러오지 못했어요.');
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [eventId]);

  if (loading) {
    return (
      <ScreenBackground style={[styles.stateContent, { paddingTop: insets.top + theme.space[6] }]}>
        <LoadingState body="모임과 참여자를 확인하고 있어요." title="약속 상세를 불러오는 중" />
      </ScreenBackground>
    );
  }

  if (error || !response) {
    return (
      <ScreenBackground style={[styles.stateContent, { paddingTop: insets.top + theme.space[6] }]}>
        <ErrorState
          action={{ label: '홈으로', onPress: () => router.replace('/') }}
          body={error ?? '다시 시도해주세요.'}
          title="약속 상세 오류"
        />
      </ScreenBackground>
    );
  }

  if (response.event.eventType === 'trip' && response.event.tripId) {
    return (
      <ScreenBackground style={[styles.stateContent, { paddingTop: insets.top + theme.space[6] }]}>
        <ErrorState
          action={{ label: '홈으로', onPress: () => router.replace('/') }}
          body="여행 일정은 홈에서 여행 화면으로 열어주세요."
          title="여행 일정이에요"
        />
      </ScreenBackground>
    );
  }

  const viewModel = buildOutingDetailViewModel(response);
  const timeLabel = formatKoreanTimeLabel(response.event.startTime);
  const meetSentence = outingMeetSentence(response.event);
  const placeAddress = response.event.placeAddress?.trim();
  const participantNames = response.participants
    .map((participant) => participant.displayName.trim())
    .filter(Boolean)
    .join(', ');
  const canOpenMeeting = response.meeting.visibility === 'saved';
  const CategoryIcon = outingCategoryIcon(response.event.category);

  return (
    <ScreenBackground style={{ paddingTop: insets.top }}>
      <ScrollView contentContainerStyle={v3ScrollContentStyle}>
        <V3Label>{formatKoreanDateLabel(response.event.startDate)}</V3Label>
        <V3Title>{viewModel.title}</V3Title>

        <V3Card>
          <V3Poster
            accessibilityLabel={[timeLabel, meetSentence, placeAddress].filter(Boolean).join(', ')}
            caption={placeAddress || null}
            icon={<CategoryIcon color={v3PosterIconColor} size={52} strokeWidth={1.8} />}
            style={styles.poster}
          >
            <Text style={v3PosterTextStyle}>
              {timeLabel ? <V3Num>{timeLabel}</V3Num> : viewModel.categoryLabel}
              {'\n'}
              {meetSentence}
            </Text>
          </V3Poster>
          <V3ListRow
            accessibilityLabel={canOpenMeeting ? `${response.meeting.name} 모임 열기` : undefined}
            caption={participantNames || null}
            disclosure={canOpenMeeting ? 'navigate' : undefined}
            icon={
              <IconTile tone="mint">
                <Users color={iconTileColor('mint')} size={V3_ICON_SIZE} strokeWidth={2} />
              </IconTile>
            }
            label={response.meeting.name}
            onPress={canOpenMeeting ? () => router.push(meetingPath(response.meeting.id)) : undefined}
          />
        </V3Card>
        <V3RowGroup>
          <V3ListRow
            disclosure="navigate"
            icon={
              <IconTile>
                <House color={iconTileColor('coral')} size={V3_ICON_SIZE} strokeWidth={2} />
              </IconTile>
            }
            label="홈으로"
            onPress={() => router.replace('/')}
          />
          <V3ListRow
            disclosure="navigate"
            icon={
              <IconTile>
                <ArrowLeft color={iconTileColor('coral')} size={V3_ICON_SIZE} strokeWidth={2} />
              </IconTile>
            }
            label="뒤로 가기"
            onPress={() => router.back()}
          />
        </V3RowGroup>
      </ScrollView>
      <V3Footer bottomInset={insets.bottom}>
        <V3Button label="약속 장부 열기" onPress={() => router.push(eventExpensesPath(response.event.id))} />
      </V3Footer>
    </ScreenBackground>
  );
}

function outingCategoryIcon(category: EventCategory | null | undefined): LucideIcon {
  switch (category) {
    case 'cafe':
      return Coffee;
    case 'meal':
      return Utensils;
    case 'date':
      return Heart;
    case 'friends':
      return Users;
    case 'activity':
      return Sparkles;
    default:
      return CalendarDays;
  }
}

const styles = StyleSheet.create({
  poster: {
    marginVertical: 10,
  },
  stateContent: {
    justifyContent: 'center',
    paddingHorizontal: theme.space[5],
  },
});
