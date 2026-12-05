import type { ReactNode } from 'react';
import { router } from 'expo-router';
import { useTripShellState } from '../trips/trip-shell-context';
import { TripScreen, TripStateCard } from './TripScreenScaffold';

export function TripExpenseWriteGate({ children }: { children: ReactNode }) {
  const shell = useTripShellState();
  if (shell?.status === 'success' && shell.detail.trip.ledgerClosed)
    return (
      <TripScreen>
        <TripStateCard
          title="마감된 장부예요"
          helper="이미 정산 요청을 보냈으므로 지출을 변경할 수 없어요."
          primaryAction={{ label: '장부로 돌아가기', onPress: () => router.replace(`/trips/${shell.tripId}/expenses`) }}
        />
      </TripScreen>
    );
  return <>{children}</>;
}
