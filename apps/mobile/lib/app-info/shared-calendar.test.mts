import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('events select one date without inheriting the trip range or future-only restriction', () => {
  const event = read('../../app/events/new.tsx');
  assert.match(event, /\[date, setDate\] = useState\(\(\) => todayString\(\)\)/);
  const calendar = event.match(/<DateCalendar\b[\s\S]*?\/>/)?.[0] ?? '';
  assert.match(calendar, /onSelectDate=\{setDate\}/);
  assert.match(calendar, /\[date\]:\s*\{\s*selected: true/);
  assert.doesNotMatch(calendar, /minDate|markingType="period"/);
  const trip = read('../trip-ui/TripDateRangeCalendar.tsx');
  assert.match(trip, /<DateCalendar[\s\S]*?minDate=\{today\}[\s\S]*?markingType="period"/);
});
