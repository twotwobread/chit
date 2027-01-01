import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { theme } from '../design/theme';

function source(relativePath: string): string {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), 'utf8');
}

/** Returns StyleSheet blocks (`name: { ... }`) that use the Jua display face. */
function displayStyleBlocks(text: string): string[] {
  const blocks: string[] = [];
  for (const match of text.matchAll(/\n\s+\w+: \{([^{}]*?)\}/g)) {
    if (/fontFamily: (theme\.)?font\.family\.display/.test(match[1])) {
      blocks.push(match[1]);
    }
  }
  return blocks;
}

function styleBlock(text: string, name: string): string {
  const match = new RegExp(`\\n\\s+${name}: \\{([^{}]*?)\\}`).exec(text);
  assert.ok(match, `missing style block ${name}`);
  return match[1];
}

const paths = {
  rows: 'lib/trip-ui/SecondaryScreenRows.tsx',
  outingDetail: 'app/events/[eventId].tsx',
  outingLedger: 'app/events/[eventId]/expenses.tsx',
  meetingDetail: 'app/meetings/[meetingId].tsx',
  tripDetail: 'app/trips/[tripId]/detail.tsx',
  tripDetailParts: 'lib/trip-ui/TripDetailScreenParts.tsx',
  flightDetail: 'app/trips/[tripId]/flights/[flightId].tsx',
  tripNew: 'app/trips/new.tsx',
  myPage: 'app/mypage.tsx',
  myPageParts: 'lib/trip-ui/MyPageParts.tsx',
} as const;

const secondaryScreens = [
  paths.outingDetail,
  paths.outingLedger,
  paths.meetingDetail,
  paths.tripDetailParts,
  paths.flightDetail,
  paths.myPage,
  paths.myPageParts,
];

describe('A. Jua display font foundation', () => {
  it('adds a display family token without changing the Pretendard body families', () => {
    assert.equal(theme.font.family.display, 'Jua-Regular');
    assert.equal(theme.font.family.regular, 'Pretendard-Regular');
    assert.equal(theme.font.family.semibold, 'Pretendard-SemiBold');
    assert.equal(theme.font.family.bold, 'Pretendard-Bold');
  });

  it('bundles Jua with its OFL license next to Pretendard', () => {
    assert.ok(existsSync(new URL('../../assets/fonts/Jua-Regular.ttf', import.meta.url)));
    const license = source('assets/fonts/Jua-LICENSE.txt');
    assert.match(license, /SIL Open Font License/);
    assert.match(license, /Jua Project Authors/);
  });

  it('registers Jua at runtime and in the native expo-font plugin', () => {
    assert.match(
      source('lib/design/fonts.ts'),
      /\[font\.family\.display\]: require\('\.\.\/\.\.\/assets\/fonts\/Jua-Regular\.ttf'\)/,
    );
    const config = source('app.config.ts');
    assert.match(config, /'\.\/assets\/fonts\/Jua-Regular\.ttf'/);
    assert.match(config, /'\.\/assets\/fonts\/Pretendard-Bold\.otf'/);
  });

  it('keeps rendering when font loading fails so system fonts can take over', () => {
    assert.match(source('app/_layout.tsx'), /if \(!fontsLoaded && !fontError\) \{\s*return null;/);
  });
});

describe('A. shared v3 canvas and palette', () => {
  it('uses the #fff8ee canvas and the v3.css tile, poster and button colours', () => {
    const { v3 } = theme.color;
    assert.equal(theme.color.bg, '#FFF8EE');
    assert.equal(v3.canvas, '#FFF8EE');
    assert.equal(v3.ink, '#24262E');
    assert.equal(v3.muted, '#626671');
    assert.equal(v3.chevron, '#858994');
    assert.equal(v3.accent, '#B4382C');
    assert.deepEqual(v3.coral, { bg: '#FFEDE7', fg: '#BD402F' });
    assert.deepEqual(v3.mint, { bg: '#E3F3EA', fg: '#18745E' });
    assert.deepEqual(v3.gold, { bg: '#FFF1CF', fg: '#925619' });
    assert.deepEqual(v3.blue, { bg: '#E8F1FF', fg: '#3868A7' });
    assert.deepEqual(v3.poster, { bg: '#E4EBDA', icon: '#547452', caption: '#414D41' });
    assert.equal(v3.button.primary, '#C63F34');
    assert.deepEqual(v3.button.pale, { bg: '#FFF0EB', fg: '#B63829' });
    assert.deepEqual(v3.button.plain, { bg: '#F3F3F3', fg: '#333740' });
  });

  it('draws flat borderless sections, 42dp tiles and 64dp rows without dividers', () => {
    const rows = source(paths.rows);
    const card = styleBlock(rows, 'card');
    assert.match(card, /borderRadius: 22/);
    assert.match(card, /paddingHorizontal: 16/);
    assert.match(card, /paddingVertical: 8/);
    assert.doesNotMatch(card, /border(Width|Color)|shadow|elevation/);
    assert.match(styleBlock(rows, 'iconTile'), /borderRadius: 16,[\s\S]*height: 42,[\s\S]*width: 42/);
    assert.match(styleBlock(rows, 'row'), /gap: 12,[\s\S]*minHeight: 64/);
    assert.doesNotMatch(rows, /divider|borderTopWidth/);
    assert.match(styleBlock(rows, 'button'), /borderRadius: 15,[\s\S]*minHeight: 50/);
    assert.match(styleBlock(rows, 'buttonText'), /flexShrink: 1/);
    assert.match(rows, /fontScale/);
    assert.match(rows, /stackTrailing/);
    assert.match(styleBlock(rows, 'poster'), /borderRadius: 23,[\s\S]*paddingVertical: 26/);
    assert.match(styleBlock(rows, 'hero'), /borderRadius: 32,[\s\S]*height: 80/);
  });

  it('sets h1/h2/poster in Jua without fontWeight and keeps Pretendard for rows and numbers', () => {
    const rows = source(paths.rows);
    for (const block of displayStyleBlocks(rows)) {
      assert.doesNotMatch(block, /fontWeight/);
    }
    assert.match(styleBlock(rows, 'title'), /fontFamily: theme\.font\.family\.display,[\s\S]*fontSize: 27/);
    assert.match(styleBlock(rows, 'sectionTitle'), /fontFamily: theme\.font\.family\.display,[\s\S]*fontSize: 19/);
    assert.match(rows, /fontFamily: theme\.font\.family\.display,\s*fontSize: 25/);
    assert.match(styleBlock(rows, 'label'), /fontFamily: theme\.font\.family\.bold/);
    assert.match(styleBlock(rows, 'num'), /fontFamily: theme\.font\.family\.bold,[\s\S]*tabular-nums/);
    assert.match(styleBlock(rows, 'buttonText'), /fontFamily: theme\.font\.family\.bold/);
  });

  it('keeps the old card chrome out of every secondary screen', () => {
    for (const path of secondaryScreens) {
      const text = source(path);
      assert.doesNotMatch(
        text,
        /\bSectionCard\b|\bBadge\b|shadow\.|borderWidth: 1/,
        `${path} should be flat v3 chrome`,
      );
      for (const block of displayStyleBlocks(text)) {
        assert.doesNotMatch(block, /fontWeight/, `${path} display styles must not set fontWeight`);
      }
    }
  });
});

describe('06. 약속 상세', () => {
  const screen = source(paths.outingDetail);

  it('shows the date label, Jua title and a poster with Pretendard time and Jua sentence', () => {
    assert.match(screen, /<V3Label>\{formatKoreanDateLabel\(response\.event\.startDate\)\}<\/V3Label>/);
    assert.match(screen, /<V3Title>\{viewModel\.title\}<\/V3Title>/);
    assert.match(screen, /<V3Num>\{timeLabel\}<\/V3Num>/);
    assert.match(screen, /outingMeetSentence\(response\.event\)/);
    assert.match(screen, /<CategoryIcon color=\{v3PosterIconColor\} size=\{52\}/);
  });

  it('nests the meeting row with the poster and keeps home/back rows on the canvas', () => {
    assert.match(
      screen,
      /<V3Card>\s*<V3Poster[\s\S]*?<V3ListRow[\s\S]*?label=\{response\.meeting\.name\}[\s\S]*?<\/V3Card>/,
    );
    assert.match(screen, /meetingPath\(response\.meeting\.id\)/);
    assert.match(screen, /response\.meeting\.visibility === 'saved'/);
    assert.match(
      screen,
      /<\/V3Card>\s*<V3RowGroup>\s*<V3ListRow[\s\S]*?label="홈으로"[\s\S]*?<V3ListRow[\s\S]*?label="뒤로 가기"/,
    );
  });

  it('pins the ledger button in a canvas footer below the scroll view', () => {
    assert.match(screen, /<ScreenBackground style=\{\{ paddingTop: insets\.top \}\}>\s*<ScrollView/);
    assert.match(
      screen,
      /<\/ScrollView>\s*<V3Footer bottomInset=\{insets\.bottom\}>\s*<V3Button label="약속 장부 열기"/,
    );
    assert.match(screen, /eventExpensesPath\(response\.event\.id\)/);
  });
});

describe('07. 약속 장부', () => {
  const screen = source(paths.outingLedger);

  it('titles the ledger with the shared total in Pretendard digits', () => {
    assert.match(screen, /<V3Label>\{eventResponse\.event\.title\}<\/V3Label>/);
    assert.match(screen, /함께 쓴 돈\{'  '\}\s*<V3Num>\{viewModel\.totalLabel\}<\/V3Num>/);
  });

  it('starts with a gold hero and a plus button that opens the composer', () => {
    assert.match(screen, /<V3Hero tone="gold">\s*<ReceiptText/);
    assert.match(screen, /<V3CenterText>아직 기록한 지출이 없어요\.<\/V3CenterText>/);
    assert.match(screen, /icon=\{<Plus /);
    assert.match(screen, /첫 지출 기록하기/);
    assert.match(screen, /const \[composerOpen, setComposerOpen\] = useState\(false\)/);
    assert.match(screen, /\{!closed && composerOpen \? \(/);
    assert.match(screen, /setComposerOpen\(false\)/);
  });

  it('previews settlement with a mint people row and keeps close guards and scope', () => {
    assert.match(screen, /<V3SectionHeader title="정산 미리보기" \/>/);
    assert.match(screen, /<IconTile tone="mint">\s*<Users /);
    assert.match(screen, /정산할 금액이 없어요/);
    assert.match(screen, /지출을 기록하면 여기에 보여요\./);
    assert.match(screen, /<LedgerClosePanel eventId=\{eventId\} onClosed=\{setClosed\} \/>/);
    assert.doesNotMatch(screen, /약속 상세로/);
    assert.doesNotMatch(screen, /TripTabBar|tripTodayPath|Day|숙소|항공편/);
  });
});

describe('08. 모임 상세', () => {
  const screen = source(paths.meetingDetail);

  it('labels the meeting and features the next event as a calendar poster', () => {
    assert.match(screen, /<V3Label>\{`내 모임 · \$\{viewModel\.members\.length\}명`\}<\/V3Label>/);
    assert.match(screen, /<V3Title>\{viewModel\.title\}<\/V3Title>/);
    assert.match(screen, /<V3SectionHeader title="다가오는 일정" \/>/);
    assert.match(
      screen,
      /<V3Poster[\s\S]*?caption=\{event\.scheduleLabel\}[\s\S]*?<CalendarDays color=\{v3PosterIconColor\} size=\{40\}/,
    );
    assert.match(source('lib/trips/meeting-detail.ts'), /scheduleLabel/);
  });

  it('shows a check-check settlement row and a pale invite button inside the member card', () => {
    assert.match(screen, /<CheckCheck /);
    assert.match(screen, /정산할 일이 없어요/);
    assert.match(screen, /title=\{`멤버 \$\{viewModel\.members\.length\}`\}/);
    assert.match(screen, /viewModel\.canCreateInvite \? \(\s*<MeetingInviteSection/);
    assert.match(screen, /tone="pale"[\s\S]*?icon=\{<Link2? /);
    assert.match(screen, /초대 링크 만들기/);
    assert.match(screen, /모임 초대 링크/);
    assert.match(screen, /viewModel\.canLeaveMeeting/);
    assert.match(screen, /member\.canRemove/);
  });

  it('collapses past events behind 전체 보기 › and drops the extra home row', () => {
    assert.match(screen, /전체 보기 ›/);
    assert.match(screen, /\{expanded && events\.length > 0 \? <EventList events=\{events\} \/> : null\}/);
    assert.doesNotMatch(screen, /label="홈으로"/);
  });
});

describe('09. 여행 상세', () => {
  const parts = source(paths.tripDetailParts);

  it('opens with a luggage poster carrying the period, then the currency row', () => {
    assert.match(
      parts,
      /<V3Poster[\s\S]*?caption=\{formatKoreanDotDateRange\(detail\.trip\.startDate, detail\.trip\.endDate\)\}/,
    );
    assert.match(parts, /<Luggage color=\{v3PosterIconColor\} size=\{42\}/);
    assert.match(
      parts,
      /label="기본 통화"[\s\S]*?trailing=\{detail\.trip\.defaultCurrency\}[\s\S]*?trailingTone="strong"/,
    );
  });

  it('lists participants with an accent role and offers the plain save button', () => {
    assert.match(parts, /`참여자 \$\{fallbackSummary\.totalCount\}명`/);
    assert.match(parts, /trailingTone="accent"/);
    assert.match(parts, /다음에도 함께한다면/);
    assert.match(parts, /모임으로 저장하면 다음 일정에도 같은 멤버를 초대할 수 있어요\./);
    assert.match(parts, /tone="plain"[\s\S]*?label="이 멤버로 모임 저장"/);
    assert.match(parts, /모임으로 저장하기/);
    assert.match(parts, /초대 없이 지금 참여자를 그대로 모임 멤버로 남겨요/);
    assert.match(parts, /canShowOneOffMeetingPromotion\(detail, currentUserId\)/);
  });

  it('keeps edit and delete reachable for the owner and relies on the trip app bar for the inset', () => {
    assert.match(parts, /label="여행 정보 수정"/);
    assert.match(parts, /여행 삭제/);
    assert.match(parts, /canManage \?/);
    assert.doesNotMatch(source(paths.tripDetail), /insets\.top/);
  });
});

describe('10. 항공편 상세', () => {
  const screen = source(paths.flightDetail);

  it('reads the ticket as centred airport/time columns with a rotated plane and dashed rule', () => {
    assert.match(screen, /<V3Label>\{formatKoreanDateLabel\(state\.flight\.departure\.localDate\)\}<\/V3Label>/);
    assert.match(screen, /<V3Title>\{card\.title\}<\/V3Title>/);
    assert.match(styleBlock(screen, 'ticket'), /alignItems: 'center'/);
    assert.match(styleBlock(screen, 'ticketText'), /fontFamily: theme\.font\.family\.bold,[\s\S]*fontSize: 22/);
    assert.match(screen, /transform: \[\{ rotate: '45deg' \}\]/);
    assert.match(styleBlock(screen, 'ticketDash'), /borderStyle: 'dashed',[\s\S]*borderTopWidth: 2/);
    assert.match(screen, /label="공유 항공편 수정"/);
  });

  it('lists passengers under 탑승자 N명 / 추가하기 and keeps private info separate', () => {
    assert.match(screen, /title=\{`탑승자 \$\{state\.flight\.passengers\.length\}명`\}/);
    assert.match(screen, /label: '추가하기'/);
    assert.match(screen, /<V3SectionHeader title="나만 보는 정보" \/>/);
    assert.match(screen, /label="예약번호와 좌석"/);
    assert.match(screen, /caption="메모도 나에게만 보여요\."/);
    assert.match(screen, /개인 정보 비공개/);
  });

  it('stores the private memo on the device only', () => {
    assert.match(screen, /flightPrivateMemoKey\(/);
    assert.match(screen, /saveFlightPrivateMemo\(AsyncStorage, /);
    assert.match(screen, /label="메모"/);
    assert.match(screen, /이 기기에만 저장돼요/);
    const api = source('lib/flights/flight-api.ts');
    assert.doesNotMatch(api, /memo/i);
  });
});

describe('11. 여행 만들기', () => {
  const screen = source(paths.tripNew);

  it('asks which schedule to create with a luggage poster for trips', () => {
    assert.match(screen, /<V3Label>일정 만들기<\/V3Label>/);
    assert.match(screen, /<V3Title>어떤 일정을 만들까요\?<\/V3Title>/);
    assert.match(
      screen,
      /<V3Poster[\s\S]*?caption="일정부터 장부와 정산까지 함께 관리해요\."[\s\S]*?<Luggage color=\{v3PosterIconColor\} size=\{46\}/,
    );
    assert.match(screen, /caption="가벼운 만남을 위한 일정"[\s\S]*?label="약속"[\s\S]*?trailing="준비 중"/);
    assert.doesNotMatch(screen, /다음 slice|후속 이슈/);
  });

  it('names the next step on the first footer action', () => {
    assert.match(screen, /creationStep === 'eventType' \? '여행 정보 입력하기'/);
  });
});

describe('14. 마이페이지', () => {
  const screen = source(paths.myPage);
  const parts = source(paths.myPageParts);

  it('uses the v3 list rows for the account, past trips and settings', () => {
    assert.match(screen, /<V3Title>마이페이지<\/V3Title>/);
    assert.match(
      screen,
      /label=\{state\.me\.user\.displayName\.trim\(\) \|\| '이름 없음'\}[\s\S]*?caption="계정 관리"/,
    );
    assert.match(screen, /<V3SectionHeader title="설정" \/>/);
    assert.match(screen, /<IconTile tone="gold">\s*<Bell /);
    assert.match(screen, /<IconTile tone="blue">\s*<Info /);
    assert.match(screen, /disclosure=\{appInfo \? 'collapse' : 'expand'\}/);
    assert.match(parts, /<IconTile tone="mint">\s*<Luggage /);
    assert.match(parts, /caption=\{formatKoreanDotDateRange\(trip\.startDate, trip\.endDate\)\}/);
    assert.match(parts, /router\.push\(tripItineraryPath\(trip\.id\)\)/);
  });
});
