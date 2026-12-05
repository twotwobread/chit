import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = (name: string) => readFile(new URL(`../trip-ui/${name}.tsx`, import.meta.url), 'utf8');

test('planner rows show start or unscheduled without changing visit order or exposing inline time actions', async () => {
  const timeline = await source('ItineraryTimeline');
  assert.match(timeline, /buildItinerarySegments\(items\)\.map/);
  assert.match(timeline, /item.startTime \|\| '미정'/);
  assert.match(timeline, /item.endTime/);
  assert.doesNotMatch(timeline, /TimelineMarker|TimeButton|onPressTime/);
  assert.match(await source('DayItineraryContent'), /onPressItem=\{handlePressTimelineItem\}/);
});

test('day planner keeps dates, list heading and add action outside its only vertical scroll view', async () => {
  const editor = await source('DayItineraryEditor');
  const content = await source('DayItineraryContent');
  assert.match(
    editor,
    /headerContent[\s\S]*renderScrollBody=\{\(body\) => \([\s\S]*<KeyboardAwareFormScrollView[\s\S]*\{body\}[\s\S]*<\/KeyboardAwareFormScrollView>[\s\S]*<TripRootFab[\s\S]*onPress=\{addPlace\}/,
  );
  assert.match(
    content,
    /styles\.placeListHeader[\s\S]*renderScrollBody\([\s\S]*viewModel\.status === 'empty'[\s\S]*<ReorderPlaceList/,
  );
  assert.equal(editor.match(/<KeyboardAwareFormScrollView\b/g)?.length, 1);
});

test('travel mode settings are disclosed on demand and announce expansion', async () => {
  const editor = await source('DayItineraryEditor');
  assert.match(editor, /\[expanded, setExpanded\] = useState\(false\)/);
  assert.match(editor, /accessibilityState=\{\{ expanded \}\}/);
  assert.match(editor, /expanded \? \(/);
});
