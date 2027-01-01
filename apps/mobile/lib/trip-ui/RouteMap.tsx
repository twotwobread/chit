import { mapAvailable } from './map-availability';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, type LatLng, type Region } from 'react-native-maps';

import { theme } from '../design';
import { buildRouteWaypointMarkerChrome, buildRouteWaypointMarkerStyle } from '../trips/route-map-marker';

export type RouteMapPlace = {
  id: string;
  order: number;
  type: keyof typeof theme.placeType;
  name: string;
  latitude?: number | null;
  longitude?: number | null;
  markerColor?: string;
  status?: 'done' | 'next' | 'todo' | 'skipped';
};

export type RouteMapPolyline = {
  id: string;
  coordinates: LatLng[];
  color?: string;
  tone?: 'done' | 'todo';
};

export type RouteMapProps = {
  places: RouteMapPlace[];
  polylines?: RouteMapPolyline[];
  initialRegion?: Region;
  emptyTitle?: string;
  emptyHelper?: string;
  selectedPlaceId?: string | null;
  style?: StyleProp<ViewStyle>;
  onPlacePress?: (place: RouteMapPlace) => void;
};

type ValidMapPlace = RouteMapPlace & { latitude: number; longitude: number };

export function RouteMap({
  emptyHelper = '좌표를 불러오면 지도를 표시해요.',
  emptyTitle = '지도에 표시할 장소가 없어요',
  initialRegion,
  onPlacePress,
  places,
  polylines,
  selectedPlaceId,
  style,
}: RouteMapProps) {
  const validPlaces = places.filter(isValidPlace);
  if (!mapAvailable || validPlaces.length === 0) {
    return (
      <View style={[styles.empty, style]}>
        <Text style={styles.emptyTitle}>{mapAvailable ? emptyTitle : '지도를 표시할 수 없어요'}</Text>
        <Text style={styles.emptyHelper}>{mapAvailable ? emptyHelper : '이 빌드에는 Android 지도 설정이 없어요.'}</Text>
      </View>
    );
  }

  const region = initialRegion ?? fitRegion(validPlaces);

  return (
    <MapView
      provider={PROVIDER_GOOGLE}
      initialRegion={region}
      showsMyLocationButton={false}
      style={[styles.map, style]}
    >
      <RouteMapOverlay
        onPlacePress={onPlacePress}
        places={validPlaces}
        polylines={polylines}
        selectedPlaceId={selectedPlaceId}
      />
    </MapView>
  );
}

export function RouteMapOverlay({
  onPlacePress,
  places,
  polylines,
  selectedPlaceId,
}: {
  places: RouteMapPlace[];
  polylines?: RouteMapPolyline[];
  selectedPlaceId?: string | null;
  onPlacePress?: (place: RouteMapPlace) => void;
}) {
  const validPlaces = places.filter(isValidPlace);
  const routeLines =
    polylines == null ? defaultPolylines(validPlaces) : polylines.map(sanitizePolyline).filter(isVisiblePolyline);

  return (
    <>
      {routeLines.map((polyline) => (
        <Polyline
          coordinates={polyline.coordinates}
          key={polyline.id}
          lineDashPattern={polyline.tone === 'todo' ? [3, 7] : undefined}
          strokeColor={polyline.color ?? (polyline.tone === 'todo' ? theme.color.green[400] : theme.color.green[600])}
          strokeWidth={polyline.tone === 'todo' ? 3 : 4}
        />
      ))}
      {validPlaces.map((place) => (
        <Marker
          coordinate={toLatLng(place)}
          key={place.id}
          onPress={onPlacePress ? () => onPlacePress(place) : undefined}
          title={place.name}
          tracksViewChanges={false}
          zIndex={place.id === selectedPlaceId ? 5 : place.status === 'next' ? 3 : 2}
        >
          <RouteMarker place={place.id === selectedPlaceId ? { ...place, status: 'next' } : place} />
        </Marker>
      ))}
    </>
  );
}

function RouteMarker({ place }: { place: RouteMapPlace }) {
  if (place.markerColor) {
    return <RouteWaypointMarker color={place.markerColor} order={place.order} status={place.status} />;
  }

  return <CategoryRouteMarker place={place} />;
}

function RouteWaypointMarker({
  color,
  order,
  status,
}: {
  color: string;
  order: number | string;
  status?: RouteMapPlace['status'];
}) {
  const chrome = buildRouteWaypointMarkerChrome(status);
  const markerStyle = buildRouteWaypointMarkerStyle(color, status);
  return (
    <View style={[styles.waypointHalo, { borderColor: chrome.haloBorderColor, borderWidth: chrome.haloBorderWidth }]}>
      <View
        style={[
          styles.waypointBadge,
          {
            backgroundColor: markerStyle.badgeBackgroundColor,
            borderColor: markerStyle.badgeBorderColor,
            borderWidth: chrome.badgeBorderWidth,
            height: chrome.badgeHeight,
            minWidth: chrome.badgeMinWidth,
            opacity: chrome.badgeOpacity,
            transform: [{ translateY: chrome.badgeTranslateY }],
          },
          chrome.highlighted ? styles.waypointBadgeHighlighted : null,
        ]}
      >
        <Text
          style={[
            styles.waypointText,
            { color: markerStyle.textColor },
            chrome.highlighted ? styles.waypointTextHighlighted : null,
          ]}
        >
          {order}
        </Text>
      </View>
    </View>
  );
}

function CategoryRouteMarker({ place }: { place: RouteMapPlace }) {
  const faded = place.status === 'done' || place.status === 'skipped';
  const highlighted = place.status === 'next';
  const size = highlighted ? 38 : 32;
  return (
    <View
      style={[
        styles.categoryPin,
        {
          backgroundColor: theme.placeType[place.type].color,
          borderRadius: size / 2,
          height: size,
          opacity: faded ? 0.5 : 1,
          width: size,
        },
      ]}
    >
      <Text style={[styles.categoryPinText, { fontSize: size * 0.46 }]}>{place.order}</Text>
    </View>
  );
}

function isValidPlace(place: RouteMapPlace): place is ValidMapPlace {
  return Number.isFinite(place.latitude) && Number.isFinite(place.longitude);
}

function toLatLng(place: ValidMapPlace): LatLng {
  return { latitude: place.latitude, longitude: place.longitude };
}

function sanitizePolyline(polyline: RouteMapPolyline): RouteMapPolyline {
  return {
    ...polyline,
    coordinates: polyline.coordinates.filter(
      (coordinate) => Number.isFinite(coordinate.latitude) && Number.isFinite(coordinate.longitude),
    ),
  };
}

function isVisiblePolyline(polyline: RouteMapPolyline): boolean {
  return polyline.coordinates.length > 1;
}

function defaultPolylines(places: ValidMapPlace[]): RouteMapPolyline[] {
  if (places.length < 2) {
    return [];
  }

  const nextIndex = Math.max(
    places.findIndex((place) => place.status === 'next'),
    places.filter((place) => place.status === 'done').length - 1,
    0,
  );
  const done = places.slice(0, nextIndex + 1).map(toLatLng);
  const todo = places.slice(nextIndex).map(toLatLng);
  const out: RouteMapPolyline[] = [];

  if (done.length > 1) {
    out.push({ coordinates: done, id: 'done', tone: 'done' });
  }
  if (todo.length > 1) {
    out.push({ coordinates: todo, id: 'todo', tone: 'todo' });
  }

  return out;
}

function fitRegion(places: ValidMapPlace[]): Region {
  const latitudes = places.map((place) => place.latitude);
  const longitudes = places.map((place) => place.longitude);
  const minLatitude = Math.min(...latitudes);
  const maxLatitude = Math.max(...latitudes);
  const minLongitude = Math.min(...longitudes);
  const maxLongitude = Math.max(...longitudes);
  const latitudeDelta = Math.max((maxLatitude - minLatitude) * 1.6, 0.01);
  const longitudeDelta = Math.max((maxLongitude - minLongitude) * 1.6, 0.01);

  return {
    latitude: (minLatitude + maxLatitude) / 2,
    latitudeDelta,
    longitude: (minLongitude + maxLongitude) / 2,
    longitudeDelta,
  };
}

const styles = StyleSheet.create({
  empty: {
    alignItems: 'center',
    backgroundColor: theme.color.surfaceSunken,
    borderColor: theme.color.borderSubtle,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    gap: theme.space[2],
    justifyContent: 'center',
    minHeight: 220,
    padding: theme.space[6],
  },
  emptyHelper: {
    color: theme.color.textMuted,
    fontFamily: theme.font.family.regular,
    fontSize: theme.font.size.caption,
    lineHeight: theme.font.size.caption * theme.font.leading.normal,
    textAlign: 'center',
  },
  emptyTitle: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.body,
    fontWeight: theme.font.weight.bold,
    textAlign: 'center',
  },
  map: {
    minHeight: 220,
  },
  categoryPin: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryPinText: {
    color: theme.color.onPrimary,
    fontFamily: theme.font.family.bold,
    fontWeight: theme.font.weight.bold,
  },
  waypointBadge: {
    alignItems: 'center',
    borderColor: theme.color.surface,
    borderRadius: theme.radius.sm,
    borderWidth: 2,
    height: 30,
    justifyContent: 'center',
    minWidth: 34,
    paddingHorizontal: theme.space[2],
    ...theme.shadow.sm,
  },
  waypointBadgeHighlighted: {
    ...theme.shadow.md,
  },
  waypointHalo: {
    alignItems: 'center',
    borderColor: 'transparent',
    borderRadius: theme.radius.md,
    justifyContent: 'center',
  },
  waypointText: {
    color: theme.color.onPrimary,
    fontFamily: theme.font.family.bold,
    fontSize: theme.font.size.caption,
    fontWeight: theme.font.weight.bold,
  },
  waypointTextHighlighted: {
    fontSize: theme.font.size.label,
  },
});
