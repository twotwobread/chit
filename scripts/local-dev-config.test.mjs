import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocument } from './local-env-core.mjs';
import { apiEnvironment, publicDevFailure } from './local-dev-config.mjs';

const fixtureConfig = `DATABASE_URL='postgres://fixture:fixture@127.0.0.1:5432/fixture?sslmode=disable'
AUTH_TOKEN_SECRET=synthetic-private-signature
OBJECT_STORAGE_PROVIDER=minio
OBJECT_STORAGE_BUCKET=fixture
OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:9000
OBJECT_STORAGE_ACCESS_KEY=synthetic-access
OBJECT_STORAGE_SECRET_KEY=synthetic-secret
GOOGLE_MAPS_API_KEY=synthetic-google
OPENAI_API_KEY=synthetic-openai
`;
const configure = (text = fixtureConfig) => apiEnvironment(parseDocument(text).values);

test('file-only settings reach allowlisted API environment, not parent; loopback is forced', () => {
  const before = { ...process.env };
  const config = configure(`${fixtureConfig}UNRELATED=not-forwarded\nNODE_OPTIONS=--inspect\nEXPO_PUBLIC_API_BASE_URL=http://elsewhere\nAPI_LISTEN_HOST=0.0.0.0\n`);
  assert.equal(config.env.AUTH_TOKEN_SECRET, 'synthetic-private-signature');
  assert.equal(config.env.GOOGLE_MAPS_API_KEY, 'synthetic-google');
  assert.equal(config.env.API_LISTEN_HOST, '127.0.0.1');
  assert.equal(config.env.PORT, '8080');
  assert.equal(config.env.OBJECT_STORAGE_FORCE_PATH_STYLE, 'true');
  for (const key of ['UNRELATED', 'NODE_OPTIONS', 'EXPO_PUBLIC_API_BASE_URL', 'HOME', 'PATH', 'GOOGLE_APPLICATION_CREDENTIALS']) assert.equal(config.env[key], undefined);
  // Never put the host's environment into assertion diagnostics.
  assert.equal(JSON.stringify({ ...process.env }) === JSON.stringify(before), true);
});

test('missing settings expose key names only', () => {
  assert.throws(() => configure('AUTH_TOKEN_SECRET=synthetic-private-signature\n'), (error) => {
    const result = publicDevFailure(error);
    assert.equal(result.status, 'missing_settings');
    assert.equal(result.missing.includes('DATABASE_URL'), true);
    assert.equal(JSON.stringify(result).includes('synthetic'), false);
    return true;
  });
});

test('remote DB, query overrides, non-MinIO storage and invalid port are rejected without values', () => {
  for (const [old, next] of [
    ['@127.0.0.1:5432', '@production.invalid:5432'],
    ['?sslmode=disable', '?sslmode=disable&host=production.invalid'],
    ['?sslmode=disable', '?service=production'],
    ['OBJECT_STORAGE_PROVIDER=minio', 'OBJECT_STORAGE_PROVIDER=gcs'],
    ['http://127.0.0.1:9000', 'https://storage.googleapis.com'],
  ]) assert.throws(() => configure(fixtureConfig.replace(old, next)), (error) => publicDevFailure(error).status === 'invalid_settings');
  for (const port of ['0', '65536', '8080/other', 'localhost:8080', '-1']) assert.throws(() => configure(`${fixtureConfig}PORT=${port}\n`));
  assert.throws(() => configure(`${fixtureConfig}OBJECT_STORAGE_PUBLIC_ENDPOINT=http://remote.invalid\n`));
});

test('arbitrary exceptions never expose text, URLs or accounts', () => {
  const result = publicDevFailure(new Error('synthetic-private-signature'));
  assert.equal(result.status, 'failed');
  assert.equal(JSON.stringify(result).includes('synthetic'), false);
});
