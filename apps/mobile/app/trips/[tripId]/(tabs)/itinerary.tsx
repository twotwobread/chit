import { useCallback, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import type { TripDay, TripDefaultTravelMode } from '@i-um/api-contract';
import { Heart } from 'lucide-react-native';
import { DayItineraryEditor } from '../../../../lib/trip-ui/DayItineraryEditor';
import { ItineraryDayHeader } from '../../../../lib/trip-ui/ItineraryDayHeader';
import { TripScreen, TripStateCard } from '../../../../lib/trip-ui/TripScreenScaffold';
import { V3Button, v3ButtonColor } from '../../../../lib/trip-ui/SecondaryScreenRows';
import { formatKoreanDateLabel } from '../../../../lib/trips/korean-date-label';
import { tripDetailPath } from '../../../../lib/trips/routes';
import { localDateString } from '../../../../lib/trips/status';
import { resolveTripShellDetail } from '../../../../lib/trips/trip-shell-detail';
import { useTripShellState } from '../../../../lib/trips/trip-shell-context';
import { updateTrip } from '../../../../lib/trips/trip-api';
import { buildTripMapDayChips, resolveTripMapSelectedDay } from '../../../../lib/trips/trip-map';

import { createLegLoader } from '../../../../lib/trips/itinerary-leg';

type ItineraryState =
  | { status: 'loading' }
  | {
      status: 'success';
      dayChips: ReturnType<typeof buildTripMapDayChips>;
      defaultTravelMode: TripDefaultTravelMode;
      selectedDay: TripDay;
    }
  | { status: 'emptyDays'; tripId: string }
  | { status: 'auth' }
  | { status: 'notFound' }
  | { status: 'error' };

export default function TripItineraryTabScreen() {
  const {
    tripId: tripIdParam,
    dayId: dayIdParam,
    initialAction: initialActionParam,
  } = useLocalSearchParams<{
    tripId?: string | string[];
    dayId?: string | string[];
    initialAction?: string | string[];
  }>();
  const tripId = Array.isArray(tripIdParam) ? tripIdParam[0] : tripIdParam;
  const routeDayId = Array.isArray(dayIdParam) ? dayIdParam[0] : dayIdParam;
  const initialAction = Array.isArray(initialActionParam) ? initialActionParam[0] : initialActionParam;
  const [legLoader] = useState(() => createLegLoader());
  const shellState = useTripShellState();
  const selectedDayIdRef = useRef<string | null>(null);
  const [state, setState] = useState<ItineraryState>({ status: 'loading' });

  const load = useCallback(
    async (preferredDayId: string | null = routeDayId ?? selectedDayIdRef.current) => {
      if (!tripId) {
        setState({ status: 'notFound' });
        return;
      }

      setState({ status: 'loading' });
      const shellDetail = resolveTripShellDetail(shellState, tripId);
      if (shellDetail.status === 'pending') {
        return;
      }
      if (shellDetail.status !== 'success') {
        setState(itineraryShellFailureState(shellDetail.status));
        return;
      }

      const detail = shellDetail.detail;
      const selectedDay = resolveTripMapSelectedDay({
        days: detail.days,
        preferredDayId,
        today: localDateString(),
      });

      if (!selectedDay) {
        selectedDayIdRef.current = null;
        setState({ status: 'emptyDays', tripId });
        return;
      }

      selectedDayIdRef.current = selectedDay.id;
      setState({
        status: 'success',
        dayChips: buildTripMapDayChips(detail.days),
        defaultTravelMode: detail.trip.defaultTravelMode,
        selectedDay,
      });
    },
    [routeDayId, shellState, tripId],
  );

  useFocusEffect(
    useCallback(() => {
      void load(routeDayId ?? selectedDayIdRef.current);
    }, [load, routeDayId]),
  );

  const selectDay = (dayId: string) => {
    selectedDayIdRef.current = dayId;
    if (tripId) {
      router.setParams({ dayId });
    }
    void load(dayId);
  };

  const updateDefaultTravelMode = useCallback(
    async (mode: TripDefaultTravelMode) => {
      if (!tripId) {
        throw new Error('Trip id is required.');
      }
      await updateTrip(tripId, { defaultTravelMode: mode });
      setState((current) => (current.status === 'success' ? { ...current, defaultTravelMode: mode } : current));
    },
    [tripId],
  );

  if (state.status === 'success') {
    return (
      <DayItineraryEditor
        legLoader={legLoader}
        date={state.selectedDay.id}
        headerContent={
          <ItineraryDayHeader
            action={
              tripId
                ? {
                    accessibilityLabel: '여행 정보 보기',
                    label: '여행 정보 ›',
                    onPress: () => router.push(tripDetailPath(tripId)),
                  }
                : undefined
            }
            days={state.dayChips.map((chip) => ({ ...chip, dateLabel: shortDayDate(chip.dateLabel) }))}
            onSelectDay={selectDay}
            selectedDayId={state.selectedDay.id}
            title={formatKoreanDateLabel(state.selectedDay.date)}
          />
        }
        footerContent={
          tripId ? (
            <V3Button
              accessibilityLabel="가고 싶은 곳 보기"
              icon={<Heart color={v3ButtonColor('plain')} size={19} strokeWidth={2.2} />}
              label="가고 싶은 곳 보기"
              onPress={() => router.push(`/trips/${tripId}/bookmarks`)}
              style={styles.bookmarks}
              tone="plain"
            />
          ) : null
        }
        initialAction={initialAction}
        defaultTravelMode={state.defaultTravelMode}
        key={state.selectedDay.id}
        onDefaultTravelModeChange={updateDefaultTravelMode}
        onRequestDayChange={selectDay}
        showHeader={false}
        tripDays={shellState?.status === 'success' ? shellState.detail.days : []}
        tripDestinations={shellState?.status === 'success' ? shellState.detail.trip.destinations : []}
        tripId={tripId ?? ''}
      />
    );
  }

  return (
    <TripScreen>
      {state.status === 'loading' ? <TripStateCard loading title="일정을 불러오는 중..." /> : null}
      {state.status === 'auth' ? (
        <TripStateCard
          primaryAction={{ label: '로그인하기', onPress: () => router.replace('/login') }}
          title="다시 로그인해주세요."
        />
      ) : null}
      {state.status === 'notFound' ? (
        <TripStateCard
          helper="삭제되었거나 접근할 수 없는 여행이에요."
          primaryAction={{ label: '홈으로', onPress: () => router.replace('/') }}
          title="여행을 찾을 수 없어요."
        />
      ) : null}
      {state.status === 'error' ? (
        <TripStateCard
          helper="잠시 후 다시 시도해주세요."
          primaryAction={{ label: '다시 시도', onPress: () => void load() }}
          title="일정을 불러올 수 없어요."
        />
      ) : null}
      {state.status === 'emptyDays' ? <EmptyDaysState tripId={state.tripId} /> : null}
    </TripScreen>
  );
}

/** `2026.12.31` → `12.31`; the mock day tags drop the year and leading zeros. */
function shortDayDate(dateLabel: string | undefined): string | undefined {
  if (!dateLabel) {
    return dateLabel;
  }
  const match = /^\d{4}\.(\d{2})\.(\d{2})$/.exec(dateLabel);
  return match ? `${Number(match[1])}.${Number(match[2])}` : dateLabel;
}

function EmptyDaysState({ tripId }: { tripId: string }) {
  return (
    <TripStateCard
      helper="여행 기간이 아직 준비되지 않았어요. 여행 정보를 확인해 주세요."
      primaryAction={{ label: '여행 정보 보기', onPress: () => router.push(tripDetailPath(tripId)) }}
      title="일정이 없어요."
    />
  );
}

function itineraryShellFailureState(status: 'auth' | 'notFound' | 'error'): ItineraryState {
  return { status };
}

const styles = StyleSheet.create({
  // Mock 01: plain heart button 8dp under the lodging card (6dp scroll gap + 2).
  bookmarks: { marginTop: 2 },
});
