import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { buildAppInfoLegalRows, type LegalLinkId, type LegalLinkOpenState } from '../app-info/legal';
import { SettingRow, SettingsList } from '../account-ui/AccountRows';
import { EmptyState, ErrorState, SkeletonCard } from '../design';
import { type TripListState } from './useMyPageController';
import { tripItineraryPath } from '../trips/routes';
import { formatTripDateRange, pastTripArchive } from '../trips/mypage';
import { styles } from './MyPageStyles';

export function AppInfoLegalRows({ state, onOpen }: { state: LegalLinkOpenState; onOpen: (id: LegalLinkId) => void }) {
  return (
    <>
      {buildAppInfoLegalRows().map((row) =>
        row.tappable ? (
          <SettingRow
            key={row.id}
            label={row.label}
            affordance={row.affordance}
            disabled={state.openingId === row.id}
            onPress={() => onOpen(row.id)}
          />
        ) : (
          <SettingRow key={row.id} label={row.label} value={row.value} />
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
    <View style={styles.section}>
      <View style={styles.between}>
        <Text accessibilityRole="header" style={styles.title}>
          지난 여행
        </Text>
        {archive?.canExpand && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            style={styles.toggle}
            onPress={() => setExpanded((v) => !v)}
          >
            <Text style={styles.link}>{expanded ? '접기' : '전체 보기'}</Text>
          </Pressable>
        )}
      </View>
      {state.status === 'loading' && <SkeletonCard title="지난 여행을 불러오는 중..." />}
      {state.status === 'error' && (
        <ErrorState action={{ label: '다시 시도', onPress: onRetry }} title="지난 여행을 불러올 수 없어요." />
      )}
      {archive &&
        (archive.rows.length ? (
          <SettingsList>
            {archive.rows.map((trip, i) => (
              <Pressable
                key={trip.id}
                accessibilityRole="button"
                accessibilityLabel={`${trip.name}, ${formatTripDateRange(trip.startDate, trip.endDate)}`}
                style={({ pressed }) => [styles.row, i > 0 && styles.divider, pressed && styles.pressed]}
                onPress={() => router.push(tripItineraryPath(trip.id))}
              >
                <View style={styles.date}>
                  <Text style={styles.meta}>{Number(trip.startDate.slice(5, 7))}월</Text>
                  <Text style={styles.name}>{trip.startDate.slice(8)}</Text>
                </View>
                <View style={styles.grow}>
                  <Text style={styles.name}>{trip.name}</Text>
                  <Text style={styles.meta}>{formatTripDateRange(trip.startDate, trip.endDate)}</Text>
                </View>
              </Pressable>
            ))}
          </SettingsList>
        ) : (
          <EmptyState title="지난 여행이 아직 없어요." body="다녀온 여행이 여기에 모여요." />
        ))}
    </View>
  );
}
