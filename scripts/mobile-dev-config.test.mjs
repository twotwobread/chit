import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocument } from './local-env-core.mjs';
import { MOBILE_KEYS, mobileEnvironment, mobileArguments, publicMobileFailure } from './mobile-dev-config.mjs';

const settings = `EXPO_PUBLIC_API_BASE_URL=http://localhost:8080
EXPO_PUBLIC_AUTH_DEV_MODE=true
EXPO_PUBLIC_RECEIPT_OCR_MODE=fixture-img-8925
EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY=synthetic-kakao
EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY=synthetic-android
EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY=synthetic-ios
EXPO_PUBLIC_INVITE_LINK_HOST=localhost
OPENAI_API_KEY=synthetic-openai
AUTH_TOKEN_SECRET=synthetic-signature
DATABASE_URL=synthetic-db
OBJECT_STORAGE_SECRET_KEY=synthetic-storage
GOOGLE_MAPS_API_KEY=synthetic-server-maps
GOOGLE_PLACES_API_KEY=synthetic-places
GOOGLE_ROUTES_API_KEY=synthetic-routes
EXPO_PUBLIC_UNLISTED=synthetic-public-secret
EXPO_NO_DOTENV=0
`;

test('exact seven public keys only; inherited secrets/injection flags never reach Expo', () => {
  const values = parseDocument(settings).values;
  const inherited = { ...Object.fromEntries(values), NODE_OPTIONS: '--require malicious', NODE_PATH: '/malicious',
    EXPO_NO_DOTENV: '0', EXPO_NO_CLIENT_ENV_VARS: '1', EAS_BUILD_PROFILE: 'preview', EXPO_TOKEN: 'synthetic-token',
    PATH: '/synthetic/bin', HOME: '/synthetic/home', TERM: 'xterm', ANDROID_HOME: '/synthetic/android' };
  const before = JSON.stringify(inherited);
  const env = mobileEnvironment(values, inherited);
  assert.deepEqual(Object.keys(env).filter((key) => key.startsWith('EXPO_PUBLIC_')).sort(), [...MOBILE_KEYS].sort());
  for (const name of ['OPENAI_API_KEY', 'AUTH_TOKEN_SECRET', 'DATABASE_URL', 'OBJECT_STORAGE_SECRET_KEY', 'GOOGLE_MAPS_API_KEY', 'GOOGLE_PLACES_API_KEY', 'GOOGLE_ROUTES_API_KEY', 'NODE_OPTIONS', 'NODE_PATH', 'EAS_BUILD_PROFILE', 'EXPO_TOKEN', 'EXPO_NO_CLIENT_ENV_VARS', 'EXPO_PUBLIC_UNLISTED']) assert.equal(Object.hasOwn(env, name), false, name);
  assert.equal(env.EXPO_NO_DOTENV, '1');
  assert.equal(env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY, 'synthetic-android');
  assert.equal(env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY, 'synthetic-ios');
  assert.equal(env.PATH, '/synthetic/bin');
  assert.equal(env.ANDROID_HOME, '/synthetic/android');
  assert.equal(JSON.stringify(inherited) === before, true);
});

test('allowlisted inline overrides preserve user UX, including intentional empty optional values', () => {
  const env = mobileEnvironment(parseDocument(settings).values, {
    EXPO_PUBLIC_API_BASE_URL: ' http://10.0.2.2:8080 ', EXPO_PUBLIC_AUTH_DEV_MODE: 'false', EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY: '',
  });
  assert.equal(env.EXPO_PUBLIC_API_BASE_URL, 'http://10.0.2.2:8080');
  assert.equal(env.EXPO_PUBLIC_AUTH_DEV_MODE, 'false');
  assert.equal(env.EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY, '');
  assert.throws(() => mobileEnvironment(parseDocument(settings).values, { EXPO_PUBLIC_API_BASE_URL: ' ' }), (error) => publicMobileFailure(error).includes('EXPO_PUBLIC_API_BASE_URL'));
});

test('API URL required, optional absent/empty stays optional, no server Android-key fallback', () => {
  assert.throws(() => mobileEnvironment(new Map(), {}));
  const env = mobileEnvironment(parseDocument('GOOGLE_MAPS_API_KEY=synthetic-server\nGOOGLE_PLACES_API_KEY=synthetic-places\n').values, { EXPO_PUBLIC_API_BASE_URL: 'https://example.invalid' });
  assert.equal(env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY, undefined);
  assert.equal(env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY, undefined);
  assert.equal(env.EXPO_PUBLIC_AUTH_DEV_MODE, undefined);
  assert.equal(env.EXPO_PUBLIC_RECEIPT_OCR_MODE, undefined);
  assert.equal(env.EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY, undefined);
});

test('invalid public settings and arbitrary exceptions never reflect values', () => {
  for (const [key, value] of [
    ['EXPO_PUBLIC_API_BASE_URL', 'https://synthetic-secret@example.invalid'],
    ['EXPO_PUBLIC_API_BASE_URL', 'https://example.invalid?key=synthetic-secret'],
    ['EXPO_PUBLIC_API_BASE_URL', 'file:///synthetic-secret'],
    ['EXPO_PUBLIC_AUTH_DEV_MODE', 'synthetic-secret'],
    ['EXPO_PUBLIC_RECEIPT_OCR_MODE', 'synthetic-secret'],
    ['EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY', 'synthetic-secret\nextra'],
  ]) {
    assert.throws(() => mobileEnvironment(parseDocument(settings).values, { [key]: value }), (error) => {
      assert.equal(publicMobileFailure(error).includes('synthetic-secret'), false);
      return true;
    });
  }
  assert.equal(publicMobileFailure(new Error('synthetic-secret')).includes('synthetic-secret'), false);
});

test('fixed Expo start flags and aliases forward without shell or project/command overrides', () => {
  const argv = ['--clear', '--port=8082', '--host', 'localhost', '--scheme', 'expo+ium', '--max-workers', '2', '-a', '--offline'];
  assert.deepEqual(mobileArguments(argv), argv);
  assert.deepEqual(mobileArguments(['--', '-c', '-p', '0', '-m', 'lan', '-g']), ['-c', '-p', '0', '-m', 'lan', '-g']);
  for (const args of [['run:android'], ['../other'], ['--config', 'other'], ['--private-key-path', 'key.pem'], ['--require', 'code'], ['--port', '8081;echo'], ['--port', '-1'], ['--port'], ['--host', 'arbitrary'], ['--clear=false'], ['--scheme', 'x;cmd'], ['--', '--', 'other']]) {
    assert.throws(() => mobileArguments(args), (error) => !publicMobileFailure(error).includes(args.at(-1)));
  }
});
