// Explicit public client settings; never infer from a prefix or a server key.
export const MOBILE_KEYS = Object.freeze([
  'EXPO_PUBLIC_API_BASE_URL',
  'EXPO_PUBLIC_AUTH_DEV_MODE',
  'EXPO_PUBLIC_RECEIPT_OCR_MODE',
  'EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY',
  'EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY',
  'EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY',
  'EXPO_PUBLIC_INVITE_LINK_HOST',
]);
const SYSTEM_KEYS = [
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'TMP', 'TEMP',
  'LANG', 'LC_ALL', 'LC_CTYPE', 'TERM', 'COLORTERM', 'TERM_PROGRAM', 'TERM_PROGRAM_VERSION',
  'DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME',
  'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'JAVA_HOME', 'CI', 'NO_COLOR', 'FORCE_COLOR',
];
class MobileDevError extends Error {
  constructor(key) { super('mobile configuration'); this.key = MOBILE_KEYS.includes(key) ? key : undefined; }
}
function fail(key) { throw new MobileDevError(key); }
export function publicMobileFailure(error) {
  return error instanceof MobileDevError && error.key
    ? `모바일 설정을 확인하세요: ${error.key} (값은 출력하지 않습니다).`
    : '모바일 시작을 완료하지 못했습니다. 설정 형식/경로·의존성·허용 인자를 확인하세요. 원문 오류는 출력하지 않습니다.';
}
export function mobileEnvironment(values, inherited) {
  const env = {};
  for (const key of SYSTEM_KEYS) if (typeof inherited[key] === 'string') env[key] = inherited[key];
  for (const key of MOBILE_KEYS) {
    // Match existing inline env usage. An explicit empty override clears a value.
    const value = Object.hasOwn(inherited, key) ? inherited[key] : values.get(key);
    if (value === undefined) continue;
    if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) fail(key);
    env[key] = value.trim();
  }
  try {
    const url = new URL(env.EXPO_PUBLIC_API_BASE_URL);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash) fail('EXPO_PUBLIC_API_BASE_URL');
  } catch { fail('EXPO_PUBLIC_API_BASE_URL'); }
  if (env.EXPO_PUBLIC_AUTH_DEV_MODE && !['true', 'false'].includes(env.EXPO_PUBLIC_AUTH_DEV_MODE)) fail('EXPO_PUBLIC_AUTH_DEV_MODE');
  if (env.EXPO_PUBLIC_RECEIPT_OCR_MODE && env.EXPO_PUBLIC_RECEIPT_OCR_MODE !== 'fixture-img-8925') fail('EXPO_PUBLIC_RECEIPT_OCR_MODE');
  // Expo reads dotenv in config, Metro and reload paths: disable it in every child.
  env.EXPO_NO_DOTENV = '1';
  return env;
}

const FLAGS = new Set(['--help', '--clear', '--reset-cache', '--no-dev', '--minify', '--https', '--dev-client', '--android', '--ios', '--web', '--tunnel', '--lan', '--localhost', '--offline', '--go', '-h', '-c', '-a', '-i', '-w', '-d', '-g']);
const OPTIONS = new Map([['--port', 'port'], ['-p', 'port'], ['--max-workers', 'workers'], ['--host', 'host'], ['-m', 'host'], ['--scheme', 'scheme']]);
export function mobileArguments(args) {
  if (!Array.isArray(args) || args.length > 64 || args.some((arg) => typeof arg !== 'string' || arg.length > 1024)) fail();
  const forwarded = args[0] === '--' ? args.slice(1) : [...args];
  for (let index = 0; index < forwarded.length; index++) {
    const token = forwarded[index];
    if (FLAGS.has(token)) continue;
    const equal = token.indexOf('=');
    const name = equal < 0 ? token : token.slice(0, equal);
    const kind = OPTIONS.get(name);
    if (!kind) fail();
    const value = equal < 0 ? forwarded[++index] : token.slice(equal + 1);
    if (typeof value !== 'string' || !value) fail();
    if (kind === 'host' && !['lan', 'localhost', 'tunnel'].includes(value)) fail();
    if (kind === 'scheme' && !/^[a-z][a-z\d+.-]*$/i.test(value)) fail();
    if (kind === 'port' && (!/^\d+$/.test(value) || Number(value) > 65535)) fail();
    if (kind === 'workers' && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1)) fail();
  }
  return forwarded;
}
