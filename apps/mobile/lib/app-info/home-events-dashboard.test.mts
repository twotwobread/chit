import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
test('home follows v2 phone panel order in empty and populated states', () => {
  const home = read('app/index.tsx');
  assert.match(
    home,
    /<BrandStamp[\s\S]*<ScheduleAlbum[\s\S]*<SettlementInbox[\s\S]*<BottomMenu selected="home" textOnly/,
  );
  assert.doesNotMatch(home, /지난 일정|내 모임|약속 만들기|여행 일정 만들기|listMeetings\(/);
  const album = read('lib/home-ui/ScheduleAlbum.tsx');
  assert.match(album, /다가오는 일정/);
  assert.match(album, /이전 일정/);
  assert.match(album, /다음 일정/);
  assert.match(album, /snapToInterval/);
  const inbox = read('lib/home-ui/SettlementInbox.tsx');
  assert.match(inbox, /내 정산[\s\S]*전체 보기[\s\S]*보낼 돈[\s\S]*filtered.slice\(0, 3\)/);
  assert.doesNotMatch(inbox, /SectionCard/);
  assert.match(read('app/settlement-requests.tsx'), /<SettlementInbox full/);
});
