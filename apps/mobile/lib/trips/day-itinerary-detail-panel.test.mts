import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildDayItineraryDetailPanel } from './day-itinerary-detail-panel';

describe('day itinerary detail panel helpers', () => {
  it('keeps place address and secondary actions in the row-tap panel while excluding delete and lodging actions', () => {
    assert.deepEqual(
      buildDayItineraryDetailPanel({
        id: 'item-1',
        version: 7,
        orderLabel: '1',
        isLodging: true,
        startTime: '09:30',
        endTime: '11:00',
        timeLabel: '09:30–11:00',
        placeId: 'place-1',
        placeName: '우메다 공중정원',
        placeType: 'sights',
        placeTypeLabel: '관광지',
        address: ' Umeda ',
        placeMemo: '노을 시간에 맞춰 방문',
      }),
      {
        title: '우메다 공중정원',
        categoryLabel: '관광지',
        address: 'Umeda',
        detailLabel: '09:30–11:00',
        memo: '노을 시간에 맞춰 방문',
        actions: {
          copyAddress: {
            label: '주소 복사',
            accessibilityLabel: '우메다 공중정원 주소 복사',
            disabled: false,
            disabledHelper: undefined,
          },
          edit: {
            label: '수정',
            accessibilityLabel: '우메다 공중정원 수정',
          },
          openMap: {
            label: 'Google 지도에서 검색',
            accessibilityLabel: '우메다 공중정원 Google 지도에서 검색, 리뷰와 사진 확인',
            url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('우메다 공중정원 Umeda')}`,
          },
        },
        excludedActions: ['delete', 'lodging'],
      },
    );
  });
});
