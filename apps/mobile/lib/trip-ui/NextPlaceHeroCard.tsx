import { StyleSheet, Text, View } from 'react-native';
import { BedDouble, Check, CircleCheck, Navigation } from 'lucide-react-native';

import { theme } from '../design';
import { buildNextPlaceHeadline } from '../trips/today-hero';
import { PlaceTypeGlyph } from './PlaceTypeIcon';
import {
  IconTile,
  iconTileColor,
  V3Button,
  V3Card,
  V3Hero,
  V3Label,
  V3ListRow,
  V3Title,
  v3ButtonColor,
  V3_ICON_SIZE,
  V3_SECTION_GAP,
} from './SecondaryScreenRows';
import { V3TextAction, v3Text } from './V3Flat';

const ROUTE_FALLBACK_COPY = '경로 정보를 준비 중이에요';
const NO_DIRECTIONS_COPY = '정확한 위치가 없어 길찾기를 사용할 수 없어요.';

/** Today v3 (mock 00): headline, one flat hero section and a recent/lodging section without dividers. */
export function NextPlaceHeroCard({
  place,
  dateLabel,
  recent,
  routeChip,
  navigationAvailable,
  arriving,
  busy,
  lodging,
  onArrive,
  onNavigate,
  onSkip,
  following,
}: {
  place: { order: number; type: keyof typeof theme.placeType; name: string; address: string; legText: string };
  /** Date and trip-day line shown above the headline, e.g. `12월 31일 목요일 · 첫째 날`. */
  dateLabel: string;
  recent?: string;
  following?: string;
  routeChip?: string;
  navigationAvailable: boolean;
  /** True while this place's arrival is being saved. */
  arriving: boolean;
  busy: boolean;
  lodging: { name: string | null; onAssign: () => void; onNavigate: (() => void) | null };
  onArrive: () => void;
  onNavigate: () => void;
  onSkip: () => void;
}) {
  const headline = buildNextPlaceHeadline(place.name);
  return (
    <View style={styles.stack}>
      <View style={styles.heading}>
        <V3Label>{dateLabel}</V3Label>
        <V3Title>{headline}</V3Title>
      </View>
      <V3Card>
        <V3Hero tone="coral">
          <PlaceTypeGlyph size={48} tone="coral" type={place.type} />
        </V3Hero>
        {/* RN margins do not collapse: hero 4 + 6 = 10 above, 6 + button's 8 = the mock's 14 below. */}
        <Text
          accessibilityLabel={[place.address, place.legText].filter(Boolean).join(' ')}
          style={[v3Text.caption, styles.address]}
        >
          {place.address || place.legText}
        </Text>
        {navigationAvailable ? (
          <Text style={[v3Text.caption, styles.route]}>{routeChip ?? ROUTE_FALLBACK_COPY}</Text>
        ) : null}
        <V3Button
          accessibilityLabel={arriving ? '처리 중' : `${place.name} 도착했어요`}
          disabled={busy}
          icon={<Check color={v3ButtonColor('primary')} size={19} strokeWidth={2.4} />}
          label={arriving ? '처리 중...' : '도착했어요'}
          onPress={onArrive}
        />
        {navigationAvailable ? (
          <V3Button
            icon={<Navigation color={v3ButtonColor('pale')} size={19} strokeWidth={2.2} />}
            label="길찾기"
            onPress={onNavigate}
            tone="pale"
          />
        ) : null}
        <V3TextAction
          accessibilityHint={following ? `다음 장소는 ${following}이에요.` : '마지막 방문 예정지예요.'}
          accessibilityLabel="이번 장소 건너뛰기"
          disabled={busy}
          label="이번 장소 건너뛰기　›"
          onPress={onSkip}
          style={styles.skip}
        />
      </V3Card>
      {navigationAvailable ? null : <Text style={v3Text.note}>{NO_DIRECTIONS_COPY}</Text>}
      <V3Card>
        {recent ? (
          <V3ListRow
            caption="최근 도착"
            icon={
              <IconTile tone="mint">
                <CircleCheck color={iconTileColor('mint')} size={V3_ICON_SIZE} strokeWidth={2} />
              </IconTile>
            }
            label={recent}
            trailing="방문 완료"
          />
        ) : null}
        <V3ListRow
          accessibilityLabel={
            lodging.name ? `오늘의 숙소 ${lodging.name} 길찾기` : '오늘의 숙소 아직 정하지 않았어요. 지정하기'
          }
          caption={lodging.name ? '오늘의 숙소' : '아직 정하지 않았어요'}
          disabled={busy}
          icon={
            <IconTile tone="coral">
              <BedDouble color={iconTileColor('coral')} size={V3_ICON_SIZE} strokeWidth={2} />
            </IconTile>
          }
          label={lodging.name ?? '오늘의 숙소'}
          onPress={lodging.name ? (lodging.onNavigate ?? undefined) : lodging.onAssign}
          trailing={lodging.name ? (lodging.onNavigate ? '길찾기' : undefined) : '지정하기'}
          trailingTone="accent"
        />
      </V3Card>
    </View>
  );
}

const styles = StyleSheet.create({
  // V3Hero already carries marginBottom 4; 6 more gives the mock's 10dp hero→address gap.
  address: { marginBottom: 6, marginTop: 6, textAlign: 'center' },
  // V3Label pulls the title up to 3dp below it assuming the shared 12dp stack gap; title→card is 8 + 12 = 20.
  heading: { alignSelf: 'stretch', gap: V3_SECTION_GAP },
  route: { color: theme.color.v3.ink, textAlign: 'center' },
  // Visual row is 20dp tall; V3TextAction hitSlop keeps the touch target at >=44dp.
  skip: { marginBottom: 15, marginTop: 2, minHeight: 20 },
  // TripScreen centres its children; the Today group claims the full column width itself.
  stack: {
    alignItems: 'stretch',
    alignSelf: 'center',
    gap: V3_SECTION_GAP,
    maxWidth: theme.layout.cardMaxW,
    width: '100%',
  },
});
