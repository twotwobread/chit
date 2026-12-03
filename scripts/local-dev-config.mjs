// Public fixed API-only environment mapping. No caller-supplied command or path.
export const REQUIRED_KEYS = Object.freeze([
  'DATABASE_URL', 'AUTH_TOKEN_SECRET', 'OBJECT_STORAGE_PROVIDER', 'OBJECT_STORAGE_BUCKET',
  'OBJECT_STORAGE_ENDPOINT', 'OBJECT_STORAGE_ACCESS_KEY', 'OBJECT_STORAGE_SECRET_KEY',
]);
const OPTIONAL_KEYS = [
  'AUTH_ALLOW_DEV_OAUTH', 'APPLE_CLIENT_ID', 'APPLE_BUNDLE_ID',
  'GOOGLE_MAPS_API_KEY', 'GOOGLE_PLACES_API_KEY', 'GOOGLE_PLACES_PHOTO_TOKEN_SECRET', 'GOOGLE_ROUTES_API_KEY',
  'OPENAI_API_KEY', 'RECEIPT_OPENAI_MODEL', 'OBJECT_STORAGE_REGION', 'OBJECT_STORAGE_PUBLIC_ENDPOINT',
  'INVITE_BASE_URL', 'INVITE_APP_SCHEME', 'INVITE_IOS_APP_IDS', 'INVITE_ANDROID_PACKAGE_NAME',
  'INVITE_ANDROID_SHA256_CERT_FINGERPRINTS', 'INVITE_APP_STORE_URL', 'INVITE_PLAY_STORE_URL',
];
export const DEV_STATUSES = Object.freeze([
  'running', 'starting', 'stopping', 'stopped', 'busy', 'cancelled', 'blocked', 'invalid_input',
  'missing_settings', 'invalid_settings', 'port_busy', 'stale_state', 'build_failed', 'start_failed', 'failed',
]);
export class LocalDevError extends Error {
  constructor(status, missing) { super(status); this.status = status; this.missing = missing; }
}
export function failDev(status) { throw new LocalDevError(status); }
export function publicDevFailure(error) {
  const status = error instanceof LocalDevError && DEV_STATUSES.includes(error.status) ? error.status : 'failed';
  return { status, ...(status === 'missing_settings' ? { missing: REQUIRED_KEYS.filter((key) => error.missing?.includes(key)) } : {}) };
}
export function safeDevResult(input) {
  if (!input || !DEV_STATUSES.includes(input.status)) return { status: 'failed' };
  return {
    status: input.status,
    ...(typeof input.owner === 'boolean' ? { owner: input.owner } : {}),
    ...(typeof input.healthy === 'boolean' ? { healthy: input.healthy } : {}),
    ...(typeof input.ready === 'boolean' ? { ready: input.ready } : {}),
    ...(input.status === 'missing_settings' ? { missing: REQUIRED_KEYS.filter((key) => input.missing?.includes(key)) } : {}),
  };
}
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
function localURL(value, protocols) {
  try {
    const url = new URL(value);
    if (!protocols.includes(url.protocol) || !LOOPBACK.has(url.hostname) || url.hash) failDev('invalid_settings');
    return url;
  } catch { failDev('invalid_settings'); }
}
export function apiEnvironment(values) {
  const missing = REQUIRED_KEYS.filter((key) => !values.get(key)?.trim());
  if (missing.length) throw new LocalDevError('missing_settings', missing);
  const database = localURL(values.get('DATABASE_URL'), ['postgres:', 'postgresql:']);
  // libpq query parameters can override the URL host; allow only this local subset.
  for (const [key, value] of database.searchParams) {
    if (key !== 'sslmode' || value !== 'disable') failDev('invalid_settings');
  }
  if (values.get('OBJECT_STORAGE_PROVIDER').trim() !== 'minio') failDev('invalid_settings');
  for (const key of ['OBJECT_STORAGE_ENDPOINT', 'OBJECT_STORAGE_PUBLIC_ENDPOINT', 'INVITE_BASE_URL']) {
    if (!values.get(key)?.trim()) continue;
    const url = localURL(values.get(key), ['http:']);
    if (url.username || url.password || url.search) failDev('invalid_settings');
  }
  const port = values.get('PORT')?.trim() || '8080';
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) failDev('invalid_settings');
  const env = {};
  for (const key of [...REQUIRED_KEYS, ...OPTIONAL_KEYS]) {
    const value = values.get(key);
    if (value !== undefined && value.trim()) env[key] = value;
  }
  env.PORT = port;
  env.API_LISTEN_HOST = '127.0.0.1';
  env.OBJECT_STORAGE_FORCE_PATH_STYLE = 'true';
  return { env, port: Number(port) };
}
