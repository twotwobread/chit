import * as fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { LOCAL_ENV_CONFIG } from './local-env-config.mjs';

const MESSAGES = Object.freeze({
  CANCELLED: '작업이 취소되었습니다. 반영 전이라면 대상 파일은 변경하지 않습니다.',
  FORMAT: '설정 파일 형식을 안전하게 해석할 수 없습니다.',
  PATH: '허용된 로컬 설정 경로가 아닙니다. 파일·소유권·링크를 직접 확인하세요.',
  CHANGED: '계획 이후 설정 파일이나 연결 경로가 변경되었습니다. 다시 계획하세요.',
  LOCKED: '다른 적용 작업 또는 남은 잠금이 있습니다. 변경 담당과 상태를 확인하세요.',
  FETCH: '지정된 비밀값 조회에 실패했습니다. 원문 오류는 출력하지 않습니다.',
  VALUE: '가져온 값은 지원하는 안전한 한 줄 형식이 아닙니다. 파일은 변경하지 않았습니다.',
  WRITE: '안전한 파일 반영에 실패했습니다. 대상 상태를 직접 확인하세요.',
  UNKNOWN: '작업을 완료하지 못했습니다. 민감할 수 있는 상세 오류는 출력하지 않습니다.',
});
class LocalEnvError extends Error {
  constructor(code) { super(MESSAGES[code]); this.code = code; }
}
function fail(code) { throw new LocalEnvError(code); }
function assertActive(signal) { if (signal?.aborted) fail('CANCELLED'); }
export function publicFailure(error) {
  return error instanceof LocalEnvError ? MESSAGES[error.code] : MESSAGES.UNKNOWN;
}
const MAX_FILE = 1024 * 1024;

// Deliberately limited dotenv AND shell-compatible data subset. Never evaluated.
export function parseDocument(content) {
  if (Buffer.byteLength(content) > MAX_FILE || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(content) || /\r(?!\n|$)/.test(content)) fail('FORMAT');
  const lines = content.split('\n');
  const values = new Map();
  const indices = new Map();
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].replace(/\r$/, '');
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const match = /^(?:export )?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!match || values.has(match[1])) fail('FORMAT');
    const [, key, raw] = match;
    let value;
    const trimmed = raw.trim();
    if ((/^\s/.test(raw) && trimmed && !trimmed.startsWith('#')) || (raw.startsWith('#'))) fail('FORMAT');
    if (trimmed.startsWith("'") || trimmed.startsWith('"')) {
      const quote = trimmed[0];
      const end = trimmed.indexOf(quote, 1);
      if (end < 0 || !/^(?:\s+#.*|\s*)$/.test(trimmed.slice(end + 1))) fail('FORMAT');
      value = trimmed.slice(1, end);
      if (quote === '"' && /[$`\\]/.test(value)) fail('FORMAT');
    } else {
      value = trimmed.replace(/(?:^|\s+)#.*$/, '').trim();
      if (/[\s'"\\$`;|&<>()]/.test(value)) fail('FORMAT');
    }
    values.set(key, value);
    indices.set(key, index);
  }
  return { lines, values, indices, newline: content.includes('\r\n') ? '\r\n' : '\n' };
}

function makePlan(document) {
  return LOCAL_ENV_CONFIG.variables.map((rule) => {
    const own = document.values.get(rule.key)?.trim();
    const fallback = rule.fallback && document.values.get(rule.fallback)?.trim();
    return {
      key: rule.key,
      action: own || fallback ? 'keep' : rule.source === 'random' ? 'generate' : 'fetch',
      ...(fallback && !own ? { via: rule.fallback } : {}),
      source: rule.source === 'random' ? 'local-random' : `${LOCAL_ENV_CONFIG.project}/${rule.secret}:latest`,
    };
  });
}
function serializeValue(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 65536 || /['\u0000-\u001f\u007f]/.test(value)) fail('VALUE');
  return `'${value}'`;
}
function render(document, additions) {
  const lines = [...document.lines];
  for (const [key, value] of additions) {
    const line = `${key}=${serializeValue(value)}`;
    const index = document.indices.get(key);
    if (index !== undefined) {
      lines[index] = line + (lines[index].endsWith('\r') ? '\r' : '');
    } else {
      if (lines.at(-1) === '') lines.pop();
      if (lines.length && document.newline === '\r\n' && !lines.at(-1).endsWith('\r')) lines[lines.length - 1] += '\r';
      lines.push(line + (document.newline === '\r\n' ? '\r' : ''), '');
    }
  }
  return lines.join('\n');
}
function identity(stat) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs, stat.mode, stat.nlink, stat.uid].join(':');
}
function directoryIdentity(root) {
  const stat = fs.lstatSync(root, { bigint: true });
  if (!stat.isDirectory() || fs.realpathSync(root) !== root || stat.uid !== BigInt(process.getuid()) || (stat.mode & 0o022n)) fail('PATH');
  return `${stat.dev}:${stat.ino}:${stat.mode}:${stat.uid}`;
}
function snapshot(target) {
  let fd;
  try {
    fd = fs.openSync(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const stat = fs.fstatSync(fd, { bigint: true });
    if (!stat.isFile() || stat.nlink !== 1n || stat.uid !== BigInt(process.getuid()) || (stat.mode & 0o022n) || stat.size > BigInt(MAX_FILE)) fail('PATH');
    const bytes = fs.readFileSync(fd);
    if (identity(fs.fstatSync(fd, { bigint: true })) !== identity(stat)) fail('CHANGED');
    const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { bytes, content, identity: identity(stat) };
  } catch (error) {
    if (error instanceof LocalEnvError) throw error;
    fail('PATH');
  } finally { if (fd !== undefined) fs.closeSync(fd); }
}

// Explicit dependency injection is for synthetic tests, not a CLI path override.
// This module is not a sandbox against modified code or hostile same-user processes.
export function openLocalDocument({ root, target, alias }) {
  try {
    if (process.platform !== 'linux' || !path.isAbsolute(root) || path.dirname(target) !== root) fail('PATH');
    const rootIdentity = directoryIdentity(root);
    const checkAlias = () => {
      if (alias && alias !== target) {
        const relative = path.relative(path.join(root, '.worktrees'), alias);
        if (relative.startsWith('..') || path.isAbsolute(relative) || path.basename(alias) !== path.basename(target) || fs.realpathSync(path.dirname(alias)) !== path.dirname(alias) || !fs.lstatSync(alias).isSymbolicLink() || fs.realpathSync(alias) !== target) fail('PATH');
      }
    };
    checkAlias();
    const original = snapshot(target);
    const document = parseDocument(original.content);
    const assertUnchanged = () => {
      try {
        if (directoryIdentity(root) !== rootIdentity) fail('CHANGED');
        checkAlias();
        const current = snapshot(target);
        if (current.identity !== original.identity || !current.bytes.equals(original.bytes)) fail('CHANGED');
      } catch { fail('CHANGED'); }
    };
    // Secret-bearing document stays inside trusted runtime code, never a tool result.
    return { document, verify: assertUnchanged };
  } catch (error) {
    if (error instanceof LocalEnvError) throw error;
    fail('PATH');
  }
}

export function createSession(repository) {
  const { root, target } = repository;
  try {
    const { document, verify: assertUnchanged } = openLocalDocument(repository);
    const plan = makePlan(document);
    return {
      plan: () => plan.map((entry) => ({ ...entry })),
      verify: assertUnchanged,
      async apply(provider, { signal } = {}) {
        let lockFd;
        let tempFd;
        let temp;
        const lock = `${target}.chit-local-env.lock`;
        try {
          assertActive(signal);
          assertUnchanged();
          try { lockFd = fs.openSync(lock, 'wx', 0o600); } catch { fail('LOCKED'); }
          assertUnchanged();
          const additions = new Map();
          for (const entry of plan) {
            assertActive(signal);
            if (entry.action === 'keep') continue;
            const rule = LOCAL_ENV_CONFIG.variables.find((item) => item.key === entry.key);
            let value;
            if (entry.action === 'generate') value = randomBytes(32).toString('hex');
            else {
              try { value = await provider.read(rule, { signal }); } catch { assertActive(signal); fail('FETCH'); }
            }
            assertActive(signal);
            serializeValue(value);
            additions.set(entry.key, value);
          }
          assertActive(signal);
          assertUnchanged();
          if (additions.size === 0) return { changed: [], durable: true };
          const content = render(document, additions);
          parseDocument(content);
          temp = path.join(root, `.chit-local-env-${randomBytes(16).toString('hex')}.tmp`);
          tempFd = fs.openSync(temp, 'wx', 0o600);
          fs.writeFileSync(tempFd, content, 'utf8');
          fs.fsyncSync(tempFd);
          fs.closeSync(tempFd);
          tempFd = undefined;
          assertActive(signal);
          assertUnchanged();
          fs.renameSync(temp, target);
          temp = undefined;
          // A post-rename fsync failure must not be described as "unchanged".
          let durable = true;
          let dirFd;
          try { dirFd = fs.openSync(root, 'r'); fs.fsyncSync(dirFd); } catch { durable = false; }
          finally { if (dirFd !== undefined) fs.closeSync(dirFd); }
          return { changed: [...additions.keys()], durable };
        } catch (error) {
          if (error instanceof LocalEnvError) throw error;
          fail('WRITE');
        } finally {
          if (tempFd !== undefined) { try { fs.closeSync(tempFd); } catch { /* no raw errors */ } }
          if (temp) { try { fs.unlinkSync(temp); } catch { /* restricted file may remain after OS failure */ } }
          if (lockFd !== undefined) {
            try { fs.closeSync(lockFd); fs.unlinkSync(lock); } catch { /* never delete another caller's lock */ }
          }
        }
      },
    };
  } catch (error) {
    if (error instanceof LocalEnvError) throw error;
    fail('PATH');
  }
}

export function createGcloudProvider({ executable = 'gcloud', execute = promisify(execFile) } = {}) {
  const run = async (args, signal) => {
    assertActive(signal);
    try {
      return await execute(executable, args, {
        shell: false, encoding: 'utf8', timeout: 30000, maxBuffer: 128 * 1024, signal,
        env: { ...process.env, CLOUDSDK_CORE_LOG_HTTP: 'false', CLOUDSDK_CORE_VERBOSITY: 'error', CLOUDSDK_CORE_DISABLE_FILE_LOGGING: 'true' },
      });
    } catch { assertActive(signal); fail('FETCH'); }
  };
  const common = [`--project=${LOCAL_ENV_CONFIG.project}`, '--quiet', '--verbosity=error'];
  return {
    async check({ signal } = {}) {
      assertActive(signal);
      let authenticated = false;
      try {
        const result = await run(['auth', 'list', '--filter=status:ACTIVE', '--format=value(account)', ...common], signal);
        authenticated = Boolean(result.stdout.trim());
      } catch { assertActive(signal); /* report status only */ }
      const sources = [];
      for (const rule of LOCAL_ENV_CONFIG.variables.filter((item) => item.source === 'gcp')) {
        let metadataAccessible = false;
        let versionEnabled = false;
        try {
          const result = await run(['secrets', 'versions', 'describe', 'latest', `--secret=${rule.secret}`, '--format=value(state)', ...common], signal);
          metadataAccessible = true;
          versionEnabled = result.stdout.trim() === 'ENABLED';
        } catch { assertActive(signal); /* metadata permission is not payload permission */ }
        sources.push({ key: rule.key, metadataAccessible, versionEnabled, payloadAccess: 'unverified' });
      }
      assertActive(signal);
      return { authenticated, sources };
    },
    async read(rule, { signal } = {}) {
      assertActive(signal);
      if (!LOCAL_ENV_CONFIG.variables.some((item) => item.source === 'gcp' && item.key === rule.key && item.secret === rule.secret)) fail('FETCH');
      // Explicit encoded output avoids gcloud's default UTF-8 formatting and
      // distinguishes the CLI newline from a newline actually in the payload.
      const result = await run(['secrets', 'versions', 'access', 'latest', `--secret=${rule.secret}`, '--format=get(payload.data)', ...common], signal);
      assertActive(signal);
      try {
        const encoded = result.stdout.trim();
        if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(encoded)) fail('FETCH');
        const bytes = Buffer.from(encoded, 'base64url');
        const normalized = encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        if (bytes.toString('base64url') !== normalized) fail('FETCH');
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch { fail('FETCH'); }
    },
  };
}
