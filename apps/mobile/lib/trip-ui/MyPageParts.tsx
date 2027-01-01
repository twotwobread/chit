import { useState } from 'react';
import { Text } from 'react-native';
import { router } from 'expo-router';
import { Luggage } from 'lucide-react-native';
import { buildAppInfoLegalRows, type LegalLinkId, type LegalLinkOpenState } from '../app-info/legal';
import { EmptyState, ErrorState, SkeletonCard } from '../design';
import { type TripListState } from './useMyPageController';
import { tripItineraryPath } from '../trips/routes';
import { pastTripArchive } from '../trips/mypage';
import { formatKoreanDotDateRange } from '../trips/korean-date-label';
import { IconTile, iconTileColor, V3_ICON_SIZE, V3Card, V3ListRow, V3SectionHeader } from './SecondaryScreenRows';
import { styles } from './MyPageStyles';

/** App info legal rows rendered inside the settings section once "앱 정보" is expanded. */
export function AppInfoLegalRows({ state, onOpen }: { state: LegalLinkOpenState; onOpen: (id: LegalLinkId) => void }) {
  return (
    <>
      {buildAppInfoLegalRows().map((row) =>
        row.tappable ? (
          <V3ListRow
            accessibilityLabel={`${row.label}, ${row.affordance}`}
            disabled={state.openingId === row.id}
            key={row.id}
            label={row.label}
            onPress={() => onOpen(row.id)}
            trailing={row.affordance}
          />
        ) : (
          <V3ListRow
            accessibilityLabel={`${row.label}, ${row.value}`}
            key={row.id}
            label={row.label}
            trailing={row.value}
            trailingTone="strong"
          />
        ),
      )}
      {state.errorMessage && <Text style={styles.legalError}>{state.errorMessage}</Text>}
    </>
  );
}

export function MyTripsSection({ state, onRetry }: { state: TripListState; onRetry: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const archive = state.status === 'ready' ? pastTripArchive(state.trips, expanded) : null;
  return (
    <>
      <V3SectionHeader
        action={
          archive?.canExpand
            ? {
                accessibilityLabel: expanded ? '지난 여행 접기' : '지난 여행 전체 보기',
                label: expanded ? '접기' : '전체 보기',
                onPress: () => setExpanded((v) => !v),
              }
            : undefined
        }
        title="지난 여행"
      />
      {state.status === 'loading' && <SkeletonCard title="지난 여행을 불러오는 중..." />}
      {state.status === 'error' && (
        <ErrorState action={{ label: '다시 시도', onPress: onRetry }} title="지난 여행을 불러올 수 없어요." />
      )}
      {archive &&
        (archive.rows.length ? (
          <V3Card>
            {archive.rows.map((trip) => (
              <V3ListRow
                accessibilityLabel={`${trip.name}, ${formatKoreanDotDateRange(trip.startDate, trip.endDate)}`}
                caption={formatKoreanDotDateRange(trip.startDate, trip.endDate)}
                disclosure="navigate"
                icon={
                  <IconTile tone="mint">
                    <Luggage color={iconTileColor('mint')} size={V3_ICON_SIZE} strokeWidth={2} />
                  </IconTile>
                }
                key={trip.id}
                label={trip.name}
                onPress={() => router.push(tripItineraryPath(trip.id))}
              />
            ))}
          </V3Card>
        ) : (
          <EmptyState title="지난 여행이 아직 없어요." body="다녀온 여행이 여기에 모여요." />
        ))}
    </>
  );
}
