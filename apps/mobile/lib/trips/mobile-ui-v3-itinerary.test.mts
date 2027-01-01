import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import type { DayItineraryViewModel } from './day-itinerary';
import {
  ITINERARY_DRAG_LONG_PRESS_MS,
  buildStepReorderDraft,
  buildUndoReorderDraft,
  directReorderCopy,
  reorderDraftItemIds,
} from './direct-reorder.ts';
import { buildEditPlaceSheetRows, resolveEditPlaceSheetSection } from './edit-place-sheet.ts';
import { buildReorderScheduleItemsRequest } from './reorder-itinerary.ts';

const read = (relativePath: string) => readFileSync(new URL(relativePath, import.meta.url), 'utf8');

function itinerary(ids: string[], version = 1): DayItineraryViewModel {
  return {
    status: 'success',
    dayLabel: '1일차',
    formattedDate: '2026.12.31',
    items: ids.map((id, index) => ({
      id,
      version,
      orderLabel: String(index + 1),
      placeName: `장소 ${id}`,
      placeType: 'cafe',
      placeTypeLabel: '카페',
      address: '서울 종로구',
    })),
  };
}

describe('direct itinerary reorder', () => {
  it('arms dragging after a 350ms hold on the handle', () => {
    assert.equal(ITINERARY_DRAG_LONG_PRESS_MS, 350);
  });

  it('moves one step for keyboard or assistive actions and ignores the edges', () => {
    const viewModel = itinerary(['a', 'b', 'c']);
    assert.deepEqual(reorderDraftItemIds(buildStepReorderDraft(viewModel, 'a', 1)!), ['b', 'a', 'c']);
    assert.deepEqual(reorderDraftItemIds(buildStepReorderDraft(viewModel, 'c', -1)!), ['a', 'c', 'b']);
    assert.equal(buildStepReorderDraft(viewModel, 'a', -1), null);
    assert.equal(buildStepReorderDraft(viewModel, 'c', 1), null);
    assert.equal(buildStepReorderDraft(viewModel, 'missing', 1), null);
    assert.equal(buildStepReorderDraft(itinerary(['a']), 'a', 1), null);
  });

  it('builds an undo draft from the saved itinerary using fresh versions', () => {
    const saved = itinerary(['b', 'a', 'c'], 2);
    const undo = buildUndoReorderDraft(saved, ['a', 'b', 'c']);
    assert.ok(undo);
    assert.deepEqual(reorderDraftItemIds(undo), ['a', 'b', 'c']);
    const request = buildReorderScheduleItemsRequest(undo);
    assert.ok(request);
    assert.ok(request.moves.every((move) => move.clientVersion === 2));
  });

  it('refuses to undo when the itinerary changed meanwhile or nothing would move', () => {
    assert.equal(buildUndoReorderDraft(itinerary(['b', 'a']), ['a', 'b', 'c']), null);
    assert.equal(buildUndoReorderDraft(itinerary(['a', 'b']), ['a', 'b']), null);
  });

  it('exposes saved, undo and recovery copy', () => {
    assert.equal(directReorderCopy.saved, '순서를 바꿨어요.');
    assert.equal(directReorderCopy.undo, '되돌리기');
    assert.equal(directReorderCopy.undone, '순서를 되돌렸어요.');
    assert.match(directReorderCopy.failed, /원래 순서/);
    assert.equal(directReorderCopy.retry, '다시 시도');
  });
});

describe('place edit sheet rows', () => {
  it('summarises type, time and memo with placeholders', () => {
    const rows = buildEditPlaceSheetRows({ placeType: 'cafe', startTime: '', endTime: '', memo: '' });
    assert.deepEqual(
      rows.map((row) => [row.key, row.label, row.value]),
      [
        ['placeType', '장소 유형', '카페'],
        ['time', '방문 시간', '미정'],
        ['memo', '메모', '추가하기'],
      ],
    );
  });

  it('shows entered values and truncates long memos', () => {
    const rows = buildEditPlaceSheetRows({
      placeType: 'food',
      startTime: '10:00',
      endTime: '11:30',
      memo: '창가 자리 예약했고 디저트도 꼭 먹어보기로 했어요',
    });
    assert.equal(rows[0].value, '식당');
    assert.equal(rows[1].value, '10:00 – 11:30');
    assert.ok(rows[2].value.endsWith('…'));
    assert.equal(
      buildEditPlaceSheetRows({ placeType: 'x', startTime: '09:00', endTime: '', memo: '' })[1].value,
      '09:00',
    );
    assert.equal(buildEditPlaceSheetRows({ placeType: 'x', startTime: '', endTime: '', memo: '' })[0].value, '선택');
  });

  it('opens the section that holds a validation error, otherwise keeps the current one', () => {
    assert.equal(resolveEditPlaceSheetSection(null, { endTime: '종료 시간을 확인해주세요.' }), 'time');
    assert.equal(resolveEditPlaceSheetSection('memo', { placeType: '선택해주세요.' }), 'placeType');
    assert.equal(resolveEditPlaceSheetSection('memo', {}), 'memo');
    assert.equal(resolveEditPlaceSheetSection(null, { form: '오류' }), null);
  });
});

describe('v3 itinerary surfaces', () => {
  const timeline = read('../trip-ui/ItineraryTimeline.tsx');
  const content = read('../trip-ui/DayItineraryContent.tsx');
  const editor = read('../trip-ui/DayItineraryEditor.tsx');
  const tab = read('../../app/trips/[tripId]/(tabs)/itinerary.tsx');
  const editPanel = read('../trip-ui/EditPlacePanel.tsx');

  it('shows the day heading with trip info link and no count or reorder button', () => {
    assert.match(tab, /formatKoreanDateLabel\(state\.selectedDay\.date\)/);
    assert.match(tab, /여행 정보 ›/);
    assert.match(tab, /가고 싶은 곳 보기/);
    assert.doesNotMatch(content, /장소 \{timelineItems\.length\}곳/);
    assert.doesNotMatch(content, /label=\{reorderAction\.label\}/);
    assert.match(content, /isToday \? '오늘의 일정'/);
    assert.match(tab, /<ItineraryDayHeader/);
    assert.match(tab, /<V3Button[\s\S]*icon=\{<Heart[\s\S]*label="가고 싶은 곳 보기"[\s\S]*tone="plain"/);
  });

  it('matches mock 01 layout: dark day tag, 18dp gutters, dashed path, single lodging/travel card', () => {
    const header = read('../trip-ui/ItineraryDayHeader.tsx');
    const editorStyles = read('../trip-ui/DayItineraryEditorStyles.ts');
    const lodging = read('../trip-ui/DayLodgingPanel.tsx');
    assert.match(header, /`\$\{day\.label\}　\$\{day\.dateLabel\}`/);
    assert.match(header, /tagSelected: \{ backgroundColor: itineraryWalletColors\.tagSelected \}/);
    assert.match(header, /accessibilityRole="tab"[\s\S]*accessibilityState=\{\{ selected \}\}/);
    assert.match(header, /v3Text\.h2Num/);
    assert.match(editorStyles, /page: \{ flex: 1, paddingHorizontal: 18, paddingTop: 14 \}/);
    assert.match(timeline, /pathDash: \{ backgroundColor: itineraryWalletColors\.pathDash/);
    assert.match(timeline, /<PlaceTypeIconTile type=\{item\.type\} \/>/);
    assert.match(timeline, /handle: \{[^}]*height: 48[^}]*width: 46/);
    assert.match(timeline, /rowDragging: \{\s*backgroundColor: itineraryWalletColors\.movingRow/);
    assert.doesNotMatch(timeline, /borderBottomWidth|borderTopWidth|<Badge|textDecorationLine/);
    assert.match(
      content,
      /<V3Card style=\{v3Styles\.pathCard\}>\s*<DayLodgingPanel[\s\S]*\{footerContent\}\s*<\/V3Card>/,
    );
    assert.match(content, /sectionTitle: \{[^}]*fontFamily: theme\.font\.family\.display/);
    assert.match(lodging, /<BedDouble color=\{iconTileColor\('coral'\)\}/);
    assert.match(lodging, /trailingTone="accent"/);
    assert.match(editor, /container: \{ gap: theme\.space\[2\] \}/);
    assert.match(editor, /<ChevronRight color=\{theme\.color\.v3\.chevron\}/);
  });

  it('drags from a handle after a long press and offers step moves for assistive tech', () => {
    assert.match(timeline, /Gesture\.Pan\(\)[\s\S]*\.activateAfterLongPress\(ITINERARY_DRAG_LONG_PRESS_MS\)/);
    assert.match(timeline, /<GestureDetector/);
    assert.match(timeline, /accessibilityActions=/);
    assert.match(timeline, /name: 'increment'/);
    assert.match(timeline, /name: 'decrement'/);
    assert.match(timeline, /onKeyDown/);
    assert.match(content, /onCommitDirectReorder\(/);
    assert.match(content, /directReorderCopy\.undo/);
    assert.match(content, /directReorderCopy\.retry/);
  });

  it('keeps day planner wiring and moves travel mode beside lodging', () => {
    assert.match(content, /footerContent/);
    assert.match(editor, /footerContent=\{/);
    assert.match(editor, /기본 이동 방식/);
  });

  it('edit sheet expands one item at a time with save first and cancel second', () => {
    assert.match(editPanel, /buildEditPlaceSheetRows\(editState\.values\)/);
    assert.match(editPanel, /resolveEditPlaceSheetSection/);
    // V3SheetRow announces `expanded`/`disabled` in its accessibilityState.
    assert.match(editPanel, /<V3SheetRow[\s\S]*expanded=\{expanded\}/);
    assert.match(editPanel, /<V3Label>\{placeSummary\.address\}<\/V3Label>/);
    assert.match(editPanel, /<V3Title>\{placeSummary\.placeName\}<\/V3Title>/);
    assert.doesNotMatch(editPanel, /borderWidth|borderTopWidth|divider/);
    assert.match(content, /label=\{isSaving \? submitView\.label : '저장하기'\}[\s\S]*label="취소"[\s\S]*tone="plain"/);
    assert.match(content, /footerKeyboardMinClearance=[\s\S]*showCloseButton=\{false\}/);
  });

  it('flat sheet variant drops border and shadow and blurs the dimmed backdrop (mocks 04/12)', () => {
    const sheet = read('../trip-ui/BottomSheet.tsx');
    assert.match(sheet, /flat\?: boolean/);
    assert.match(sheet, /<BlurView/);
    assert.match(
      sheet,
      /flatSheet: \{[^}]*borderTopLeftRadius: 26[^}]*borderWidth: 0[^}]*elevation: 0[^}]*paddingHorizontal: 20/,
    );
    assert.match(
      sheet,
      /flatGrabber: \{[^}]*backgroundColor: itineraryWalletColors\.sheetHandle[^}]*height: 2,[^}]*width: 24/,
    );
    assert.match(sheet, /flatFooter: \{[^}]*borderTopWidth: 0/);
    assert.match(read('../trip-ui/TripWalletSheet.tsx'), /<BottomSheet flat /);
  });
});
