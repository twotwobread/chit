import { StyleSheet, Text, View } from 'react-native';
import { HeroActions, HeroCard, HeroHeader, InlineAction, PlacePin, theme } from '../design';

const ROUTE_FALLBACK_COPY = '경로 정보를 준비 중이에요';
export function NextPlaceHeroCard({
  place,
  recent,
  routeChip,
  navigationAvailable,
  arriveLabel,
  busy,
  onArrive,
  onNavigate,
  onSkip,
  following,
}: {
  place: { order: number; type: keyof typeof theme.placeType; name: string; address: string; legText: string };
  recent?: string;
  following?: string;
  routeChip?: string;
  navigationAvailable: boolean;
  arriveLabel: string;
  busy: boolean;
  onArrive: () => void;
  onNavigate: () => void;
  onSkip: () => void;
}) {
  const arrival = { label: arriveLabel, disabled: busy, onPress: onArrive };
  return (
    <HeroCard
      variant="panel"
      header={
        <HeroHeader
          eyebrow="다음 장소"
          title={place.name}
          body={place.address}
          meta={
            <View style={styles.meta}>
              <PlacePin order={place.order} size={40} type={place.type} />
              <Text style={styles.helper}>{place.legText}</Text>
            </View>
          }
        />
      }
    >
      <Text style={styles.helper}>최근 도착 · {recent ?? '아직 없음'}</Text>
      {navigationAvailable ? <Text style={styles.chip}>{routeChip ?? ROUTE_FALLBACK_COPY}</Text> : null}
      <HeroActions
        primary={navigationAvailable ? { label: '길찾기', onPress: onNavigate } : arrival}
        secondary={navigationAvailable ? arrival : undefined}
      />
      <InlineAction
        label={following ? `이곳 건너뛰기 · 다음: ${following}` : '이곳 건너뛰기 · 마지막 방문 예정지'}
        disabled={busy}
        onPress={onSkip}
      />
    </HeroCard>
  );
}
const styles = StyleSheet.create({
  meta: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  helper: { color: theme.color.textMuted, fontSize: theme.font.size.label },
  chip: { color: theme.color.textStrong, fontWeight: '700', fontSize: theme.font.size.subhead },
});
