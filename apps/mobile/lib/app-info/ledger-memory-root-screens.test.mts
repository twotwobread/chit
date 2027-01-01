import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { theme } from '../design/theme';

const read = (relativePath: string) => readFileSync(new URL(relativePath, import.meta.url), 'utf8');

test('home uses the wordmark without a redundant title or tagline and keeps root destinations', () => {
  const homeSource = read('../../app/index.tsx');
  const bottomMenuSource = read('../navigation/bottom-menu-tabs.ts');

  assert.doesNotMatch(homeSource, /기록은 정확하게, 기억은 다정하게|>홈<\/Text>/);
  assert.match(homeSource, /<BrandStamp/);
  assert.match(bottomMenuSource, /label: '홈'/);
  assert.match(bottomMenuSource, /label: '마이'/);
});

test('root trip cards avoid retired dark graphite aliases and use Ledger Memory tokens', () => {
  const source = read('../home-ui/TripCards.tsx');

  assert.doesNotMatch(source, /chit\.(charcoal|charcoalElevated|acidLimeSofter|acidLime|graphite)/);
  assert.match(source, /hero:[\s\S]*backgroundColor: theme\.color\.shellHighest/);
  assert.match(source, /heroDayBadge:[\s\S]*backgroundColor: theme\.color\.chit\.inkRaised/);
  assert.match(source, /heroDate:[\s\S]*color: theme\.color\.chit\.inkSoft/);
  assert.match(source, /upcomingHomeHero:[\s\S]*backgroundColor: theme\.color\.memorySurface/);
});

test('My archive shares its headline size with the home album and leaves settlement to the ledger tab', () => {
  // v3: My Page section titles use the shared Jua h2 (V3SectionHeader) from the approved 360dp mock.
  assert.match(read('../trip-ui/MyPageParts.tsx'), /<V3SectionHeader[\s\S]*?title="지난 여행"/);
  assert.match(read('../home-ui/ScheduleAlbum.tsx'), /headingText:[^}]*theme\.font\.size\.headline/);
  assert.doesNotMatch(read('../trip-ui/useMyPageController.ts'), /getMySettlementSummary/);
});

test('failed profile refresh after refocus releases a pending archive to its retry state', () => {
  const controller = read('../trip-ui/useMyPageController.ts');
  assert.match(
    controller,
    /void loadTrips\(\);\s*\} catch \(e\) \{[\s\S]*?setTripState\(\(s\) => \(s\.status === 'loading' \? \{ status: 'error' \} : s\)\)/,
  );
  assert.match(read('../trip-ui/MyPageParts.tsx'), /state\.status === 'error'[\s\S]*?onPress: onRetry/);
});

test('archive opens the itinerary and keeps information reachable in both populated and empty itineraries', () => {
  assert.match(read('../trip-ui/MyPageParts.tsx'), /router\.push\(tripItineraryPath\(trip\.id\)\)/);
  const itinerary = read('../../app/trips/[tripId]/(tabs)/itinerary.tsx');
  // v3: populated days reach trip info from the date heading link (announced as "여행 정보 보기").
  assert.match(
    itinerary,
    /accessibilityLabel: '여행 정보 보기',\s*label: '여행 정보 ›',\s*onPress: \(\) => router\.push\(tripDetailPath\(tripId\)\)/,
  );
  assert.match(itinerary, /label: '여행 정보 보기'[\s\S]*?tripDetailPath\(tripId\)/);
});

test('root action affordances use action, link, and semantic tokens with sufficient contrast', () => {
  assert.equal(theme.color.actionPrimary, theme.color.chit.actionCoral);
  assert.equal(theme.color.textLink, theme.color.chit.infoBlue);
  assert.notEqual(theme.color.credit, theme.color.brandAccent);
  assert.notEqual(theme.color.debit, theme.color.brandAccent);

  const notificationsSource = read('../../app/notifications.tsx');
  assert.match(notificationsSource, /notificationAction:[\s\S]*color: theme\.color\.textLink/);
});
