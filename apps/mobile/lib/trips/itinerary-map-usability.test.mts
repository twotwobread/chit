import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { buildDayItineraryViewModel, type DayItineraryRowViewModel } from './day-itinerary';
import { buildDayItineraryDetailMapPlace, buildDayItineraryDetailPanel } from './day-itinerary-detail-panel';

const item: DayItineraryRowViewModel = {
  id: 'schedule-1',
  version: 1,
  orderLabel: '1',
  placeName: '카페',
  placeType: 'cafe',
  placeTypeLabel: '카페',
  address: '서울',
};

describe('itinerary usability regressions', () => {
  it('retains schedule coordinates through the detail map marker', () => {
    const vm = buildDayItineraryViewModel({
      day: { date: '2026-07-10', dayOrder: 1, lodgingPlace: null },
      scheduleItems: [
        {
          id: item.id,
          itemOrder: 1,
          version: 1,
          isLodging: false,
          startTime: null,
          endTime: null,
          arrivedAt: null,
          skippedAt: null,
          place: {
            id: 'place-1',
            name: item.placeName,
            placeType: 'cafe',
            address: item.address,
            routablePlace: { provider: 'google', googlePlaceId: 'google-shop', latitude: 37.5, longitude: 127 },
          },
        },
      ],
    });
    assert.equal(vm.status, 'success');
    if (vm.status !== 'success') return;
    const listing = buildDayItineraryDetailPanel(vm.items[0]!).actions.openMap;
    assert.equal(listing.label, 'Google 지도에서 장소 보기');
    assert.equal(new URL(listing.url).searchParams.get('query_place_id'), 'google-shop');
    assert.deepEqual(buildDayItineraryDetailMapPlace(vm.items[0]!), {
      id: item.id,
      order: 1,
      type: 'cafe',
      name: '카페',
      latitude: 37.5,
      longitude: 127,
    });
    assert.equal(buildDayItineraryDetailMapPlace(item), null);
    assert.equal(buildDayItineraryDetailMapPlace({ ...item, latitude: 0, longitude: 0 })?.latitude, 0);
    assert.equal(buildDayItineraryDetailMapPlace({ ...item, latitude: 91, longitude: 0 }), null);
  });
  it('wires long press through the existing native press surface without replacing normal taps', () => {
    for (const file of [
      'trip-ui/ItineraryTimeline.tsx',
      'trip-ui/CompactActionRow.tsx',
      'design/foundation/interactive-surface.tsx',
    ]) {
      const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      assert.match(source, /onLongPress/);
      assert.match(source, /onPress/);
    }
    const content = readFileSync(new URL('../trip-ui/DayItineraryContent.tsx', import.meta.url), 'utf8');
    assert.match(content, /onLongPressItem=\{/);
    assert.match(content, /onPressItem=\{handlePressTimelineItem\}/);
    assert.match(content, /selectedPlaceId=\{mapPlace.id\}/);
  });
});
