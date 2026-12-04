import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const cwd = fileURLToPath(new URL('../../', import.meta.url));
function evaluateConfig(key?: string) {
  return spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
    import assert from 'node:assert/strict';
    const imported = await import('./app.config.ts');
    const configure = typeof imported.default === 'function' ? imported.default : imported.default.default;
    const config = configure({ config: {} });
    assert.equal(config.ios.config.googleMapsApiKey, 'synthetic-ios-sdk-key');
    assert.equal(config.android.config?.googleMaps?.apiKey, undefined);
  `,
    ],
    {
      cwd,
      encoding: 'utf8',
      // Never load or inherit real project configuration/credentials for this test.
      env: {
        PATH: process.env.PATH,
        EXPO_NO_DOTENV: '1',
        EXPO_PUBLIC_AUTH_DEV_MODE: 'true',
        EAS_BUILD_PLATFORM: 'ios',
        ...(key ? { EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY: key } : {}),
      },
    },
  );
}

test('iOS native build config injects its own key without an Android/server fallback', () => {
  const result = evaluateConfig('synthetic-ios-sdk-key');
  assert.equal(result.status, 0, result.stderr);
});

test('iOS EAS build fails clearly when its SDK key is missing', () => {
  const result = evaluateConfig();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY is required/);
});
