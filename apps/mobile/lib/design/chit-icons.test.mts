import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

test('Chit glyphs supplement visible actions and confirmed visits', () => {
  const source = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const hero = source('../trip-ui/NextPlaceHeroCard.tsx');
  assert.match(hero, /<ChitIcon name="route"[^>]*\/>\}\s+label="길찾기"/);
  assert.match(hero, /caption="최근 도착"[\s\S]*?<ChitIcon name="confirmed"[\s\S]*?trailing="방문 완료"/);
  assert.match(source('../trip-ui/MapMemories.tsx'), /<ChitIcon name="receipt"[\s\S]*?'영수증 보기'/);
  assert.match(source('../navigation/TripWalletHandle.tsx'), /<ChitIcon name="wallet"/);
});
