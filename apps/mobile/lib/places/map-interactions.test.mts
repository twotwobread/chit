import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { buildGooglePlacePoiResult, resolveGooglePlaceActiveSearchSource } from './map-interactions';

const region = { latitude: 35.68, longitude: 139.76, latitudeDelta: 0.02, longitudeDelta: 0.03 };

describe('map interaction regressions', () => {
  it('uses moved viewport on submit even with an old destination selected', () => {
    const source = resolveGooglePlaceActiveSearchSource(
      { kind: 'tripDestination', destinationId: 'osaka' },
      region,
      true,
    );
    assert.equal(source?.kind, 'mapRegion');
    assert.equal(source && 'latitude' in source ? source.latitude : null, region.latitude);
    assert.equal(source && 'longitude' in source ? source.longitude : null, region.longitude);
  });
  it('retains explicit destination selection until the map moves', () => {
    const destination = { kind: 'tripDestination' as const, destinationId: 'osaka' };
    assert.equal(resolveGooglePlaceActiveSearchSource(destination, region, false), destination);
  });
  it('turns a native map shop tap into a selectable Google place', () => {
    assert.deepEqual(buildGooglePlacePoiResult({ placeId: 'google-shop', name: '카페', coordinate: region }), {
      id: 'google-shop',
      placeName: '카페',
      address: '',
      typeHint: '장소',
      latitude: 35.68,
      longitude: 139.76,
    });
    assert.equal(buildGooglePlacePoiResult({ placeId: '', name: '카페', coordinate: region }), null);
    assert.equal(
      buildGooglePlacePoiResult({ placeId: 'bad', name: '카페', coordinate: { latitude: NaN, longitude: 0 } }),
      null,
    );
  });
  it('wires native POI taps and preserves moved-map state while typing', () => {
    const source = readFileSync(new URL('../trip-ui/GooglePlaceMapSearch.tsx', import.meta.url), 'utf8');
    assert.match(source, /onPoiClick=\{handlePoiClick\}/);
    assert.match(source, /resolveGooglePlaceActiveSearchSource\(activeBiasSource, mapRegion, regionDirty\)/);
    const updateQuery = source.split('const updateQuery =')[1]?.split('const selectResult =')[0] ?? '';
    assert.doesNotMatch(updateQuery, /setRegionDirty\(false\)/);
  });
  it('uses Google Maps on both map surfaces and configures the iOS SDK key', () => {
    for (const file of ['GooglePlaceMapSearch.tsx', 'RouteMap.tsx']) {
      assert.match(
        readFileSync(new URL(`../trip-ui/${file}`, import.meta.url), 'utf8'),
        /provider=\{PROVIDER_GOOGLE\}/,
      );
    }
    const config = readFileSync(new URL('../../app.config.ts', import.meta.url), 'utf8');
    assert.match(config, /EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY/);
    assert.match(config, /googleMapsApiKey: googleMapsIosApiKey/);
  });
});
