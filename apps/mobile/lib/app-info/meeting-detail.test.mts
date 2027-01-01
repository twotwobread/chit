import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const repoRoot = join(import.meta.dirname, '..', '..', '..', '..');

function readRepoFile(path: string): string {
  return readFileSync(join(repoRoot, path), 'utf8');
}

describe('meeting detail source contract', () => {
  it('extends the meeting detail API with members and events', () => {
    const openapi = readRepoFile('packages/api-contract/openapi.yaml');

    assert.match(openapi, /GetMeetingResponse:/);
    assert.match(openapi, /members:\n\s+type: array\n\s+items:\n\s+\$ref: '#\/components\/schemas\/MeetingMember'/);
    assert.match(openapi, /events:\n\s+type: array\n\s+items:\n\s+\$ref: '#\/components\/schemas\/Event'/);
  });

  it('opens saved meeting details from Home without exposing one-off meetings as targets', () => {
    const section = readRepoFile('apps/mobile/lib/home-ui/HomeMeetings.tsx');
    const sheet = readRepoFile('apps/mobile/lib/home-ui/CreationSheet.tsx');

    assert.match(sheet, /router\.push\(`\/meetings\/\$\{meeting\.id\}`\)/);
    assert.match(section, /open\(\{ type: 'choose', meeting: m \}\)/);
    assert.match(section, /visibility === 'saved'/);
  });

  it('adds a normal meeting detail page with event, settlement, and member sections', () => {
    const detailScreen = readRepoFile('apps/mobile/app/meetings/[meetingId].tsx');

    assert.match(detailScreen, /다가오는 일정/);
    assert.match(detailScreen, /정산할 일/);
    assert.match(detailScreen, /지난 일정/);
    assert.match(detailScreen, /멤버/);
    assert.match(detailScreen, /getMeeting/);
    assert.match(detailScreen, /getMySettlementSummary\(meetingId\)/);
  });
});
