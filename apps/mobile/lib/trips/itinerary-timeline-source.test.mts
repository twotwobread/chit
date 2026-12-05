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

test('travel mode settings are disclosed on demand and announce expansion', async () => {
  const editor = await source('DayItineraryEditor');
  assert.match(editor, /\[expanded, setExpanded\] = useState\(false\)/);
  assert.match(editor, /accessibilityState=\{\{ expanded \}\}/);
  assert.match(editor, /expanded \? \(/);
});
