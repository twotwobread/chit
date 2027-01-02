import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildRootStackScreenOptions } from './root-stack-options';

const rootStackScreenOptions = buildRootStackScreenOptions('ios', false);

test('root stack hides the default native header to avoid wasting top-screen space', () => {
  assert.equal(rootStackScreenOptions.headerShown, false);
  assert.ok(!('title' in rootStackScreenOptions));
  assert.ok(!('headerStyle' in rootStackScreenOptions));
  assert.ok(!('headerTintColor' in rootStackScreenOptions));
  assert.ok(!('headerTitleStyle' in rootStackScreenOptions));
});

test('light home and login screens request dark system status icons on the root stack', () => {
  assert.equal(rootStackScreenOptions.statusBarStyle, 'dark');
});

test('only Expo Go on iOS must omit the unsupported per-screen status bar style', () => {
  const options = buildRootStackScreenOptions('ios', true);
  assert.ok(!('statusBarStyle' in options));
  assert.equal(options.headerShown, false);
  assert.deepEqual(options.contentStyle, rootStackScreenOptions.contentStyle);
  assert.equal(buildRootStackScreenOptions('android', true).statusBarStyle, 'dark');
  assert.equal(buildRootStackScreenOptions('android', false).statusBarStyle, 'dark');
});
