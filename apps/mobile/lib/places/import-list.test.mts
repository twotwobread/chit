import assert from 'node:assert/strict';
import test from 'node:test';
import { mapHint, takeoutPlaces } from './import-list.ts';
test('Takeout: quoted comma, multiline note, BOM and duplicate URL', () => {
  const u = 'https://www.google.com/maps/search/?api=1&query_place_id=ChIJ1';
  assert.deepEqual(takeoutPlaces(`\ufeffTitle,Note,URL,Tags\r\n"A, B","a\nb",${u},\r\nAgain,,${u},`), [
    { name: 'A, B', id: 'ChIJ1' },
  ]);
});
test('reject unrecognized exports and shared list links rather than importing fake places', () => {
  assert.throws(() => takeoutPlaces('name,other\nfoo,bar'));
  assert.throws(() => mapHint('https://maps.app.goo.gl/list'));
  assert.throws(() => mapHint('https://www.google.com/maps/placelists/list/foo'));
  assert.throws(() => mapHint('https://example.com/maps/place/Seoul'));
  assert.equal(mapHint('https://www.google.com/maps/place/Seoul+Station').name, 'Seoul Station');
});
