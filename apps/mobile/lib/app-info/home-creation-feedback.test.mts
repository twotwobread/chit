import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
test('both create CTAs use the same surface; meeting gets the compact variant', () => {
  assert.match(source('lib/home-ui/ScheduleAlbum.tsx'), /<HomeCreateButton label="일정 만들기"/);
  assert.match(source('lib/home-ui/HomeMeetings.tsx'), /<HomeCreateButton compact label="모임 만들기"/);
});
test('embedded destination input stays outside the scrolling results and replaces the legacy search card', () => {
  const wizard = source('app/trips/new.tsx');
  assert.match(wizard, /embedded && creationStep === 'tripDetails' && wizardStep === 'destinations'/);
  assert.match(wizard, /const ResultsScroll = overlayKeyboard \? ScrollView : KeyboardAwareFormScrollView/);
  assert.match(wizard, /<\/ResultsScroll>\s*\{searchOverlay\}/);
  assert.match(wizard, /automaticallyAdjustKeyboardInsets: true/);
  assert.match(wizard, /accessibilityLabel="검색 키보드 닫기"/);
  const sheet = source('lib/home-ui/CreationSheet.tsx');
  assert.match(sheet, /enabled=\{!\(Platform\.OS === 'ios' && screen === 'trip'\)\}/);
  assert.match(wizard, /const overlayKeyboard = embedded && Platform\.OS === 'ios'/);
  assert.match(wizard, /!pinnedSearch && \(\s*<SectionCard>/);
});
