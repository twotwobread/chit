import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const cwd = fileURLToPath(new URL('../../', import.meta.url));
function evaluateConfig(key?: string, shared = false, androidKey?: string) {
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
    const buildProperties = config.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-build-properties');
    assert.equal(buildProperties?.[1]?.ios?.deploymentTarget, '15.5');
    assert.equal(config.ios.config.googleMapsApiKey, ${JSON.stringify(key ?? androidKey)});
    assert.equal(config.android.config?.googleMaps?.apiKey, ${JSON.stringify(androidKey)});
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
        ...(androidKey ? { EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY: androidKey } : {}),
        ...(shared ? { GOOGLE_MAPS_IOS_USE_ANDROID_KEY: 'true' } : {}),
      },
    },
  );
}

test('iOS native build config injects its own key without an Android/server fallback', () => {
  const result = evaluateConfig('synthetic-ios-sdk-key');
  assert.equal(result.status, 0, result.stderr);
});

test('explicit shared-key mode uses Android variable only when opted in', () => {
  const shared = evaluateConfig(undefined, true, 'synthetic-shared-key');
  assert.equal(shared.status, 0, shared.stderr);
  assert.notEqual(evaluateConfig(undefined, false, 'synthetic-android-only').status, 0);
  const dedicated = evaluateConfig('synthetic-ios-sdk-key', true, 'synthetic-shared-key');
  assert.equal(dedicated.status, 0, dedicated.stderr);
});

test('iOS EAS build fails clearly when its SDK key is missing', () => {
  const result = evaluateConfig();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY is required/);
});
