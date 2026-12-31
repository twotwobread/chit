import {
  buildGooglePlaceSearchBiasFromRegion,
  type GooglePlaceMapCoordinate,
  type GooglePlaceSearchMapRegion,
  type GooglePlaceSearchRowViewModel,
  type SearchBiasSource,
} from './google-search';

export function resolveGooglePlaceActiveSearchSource(
  activeSource: SearchBiasSource | null,
  region: GooglePlaceSearchMapRegion,
  regionDirty: boolean,
): SearchBiasSource | null {
  if (!regionDirty && activeSource) {
    return activeSource;
  }
  const bias = buildGooglePlaceSearchBiasFromRegion(region);
  return bias ? { kind: 'mapRegion', ...bias } : null;
}

export function buildGooglePlacePoiResult(poi: {
  placeId: string;
  name: string;
  coordinate: GooglePlaceMapCoordinate;
}): GooglePlaceSearchRowViewModel | null {
  const id = poi.placeId.trim();
  const { latitude, longitude } = poi.coordinate;
  if (
    !id ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return null;
  }
  return { id, placeName: poi.name.trim() || '선택한 장소', address: '', typeHint: '장소', latitude, longitude };
}
