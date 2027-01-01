import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import type { AuthClientDeps } from '../auth/client.ts';
import { getTripWallet, createWalletTransaction } from './wallet-api.ts';

// Load the same client singleton as the mobile TypeScript modules under the Node test runner.
const { OpenAPI, AuthService } = createRequire(import.meta.url)(
  '@i-um/api-contract',
) as typeof import('@i-um/api-contract');

test('authenticated generated client reads caller balances and posts one transaction with no owner override', async (t) => {
  const session = {
    user: { id: 'self', displayName: '여행자' },
    tokens: {
      accessToken: 'test-access',
      refreshToken: 'test-refresh',
      accessTokenExpiresAt: 'later',
      refreshTokenExpiresAt: 'later',
    },
  };
  const original = { BASE: OpenAPI.BASE, TOKEN: OpenAPI.TOKEN };
  t.after(() => {
    Object.assign(OpenAPI, original);
  });
  const deps: AuthClientDeps = {
    authService: AuthService,
    configureApi: (token) => {
      OpenAPI.BASE = 'https://wallet.invalid';
      OpenAPI.TOKEN = token;
    },
    readStoredSession: async () => ({ status: 'ready', session }),
    getStoredSession: async () => session,
    saveStoredSession: async () => {},
    clearStoredSession: async () => {},
    clearProviderLocalSessions: async () => {},
  };
  const balances = [{ currency: 'JPY', personalMinor: -421, fundMinor: 23 }];
  const transaction = {
    currency: 'JPY',
    kind: 'transfer',
    walletSource: 'personal',
    amountMinor: 51,
    requestId: 'mobile-1',
  } as const;
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer test-access');
    calls.push(`${init.method} ${url}`);
    if (init.method === 'GET') return Response.json({ balances });
    assert.deepEqual(JSON.parse(String(init.body)), transaction);
    return new Response(null, { status: 204 });
  });
  assert.deepEqual(await getTripWallet('trip-a', deps), { balances });
  await createWalletTransaction('trip-a', transaction, deps);
  assert.deepEqual(calls, [
    'GET https://wallet.invalid/trips/trip-a/wallet',
    'POST https://wallet.invalid/trips/trip-a/wallet/transactions',
  ]);
});
