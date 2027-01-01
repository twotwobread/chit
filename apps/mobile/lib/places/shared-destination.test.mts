import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSharedDestination } from './shared-destination.ts';
test('recognizes a map place locally and leaves opaque or lookalike links for manual input', () => {
  assert.equal(parseSharedDestination('https://www.google.com/maps/place/Example+Cafe').name, 'Example Cafe');
  assert.equal(parseSharedDestination('https://maps.app.goo.gl/synthetic').name, '');
  assert.equal(parseSharedDestination('https://map.naver.com.example.test/maps/place/no', 'unsafe').name, '');
  assert.equal(parseSharedDestination('[네이버 지도]\n가상 카페\nhttps://naver.me/sample').name, '가상 카페');
});
