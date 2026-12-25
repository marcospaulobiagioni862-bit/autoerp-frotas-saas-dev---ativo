import assert from 'node:assert/strict';
import React from 'react';
import TestRenderer from 'react-test-renderer';
import { cachedRead, invalidateAllCache } from '../../api/requestCache';
import { AuthProvider, createClearSessionHandler, executeLogout } from '../AuthProvider';
import { createSessionAwareFetch, isAuthenticationExpiredError } from '../sessionExpiry';

const { act } = TestRenderer;

async function main() {
  invalidateAllCache();

  let fetchCount = 0;
  const fetcher = async () => {
    fetchCount += 1;
    return { user: fetchCount === 1 ? 'alice' : 'bob' };
  };

  // 1. Popula o cache como usuario 1
  const first = await cachedRead('test:session:me', fetcher);
  assert.deepEqual(first, { user: 'alice' });
  assert.equal(fetchCount, 1);

  // 2. Segunda leitura dentro do TTL reaproveita o cache
  const cached = await cachedRead('test:session:me', fetcher);
  assert.deepEqual(cached, { user: 'alice' });
  assert.equal(fetchCount, 1);

  // 3. Logout deve invalidar todo o cache (mesmo antes de expirar o TTL de 10s)
  let userCleared = false;
  await executeLogout(
    { logout: async () => {} },
    () => {
      userCleared = true;
    },
  );
  assert.equal(userCleared, true);

  // 4. Leitura apos logout nao pode retornar dado do usuario anterior
  const afterLogout = await cachedRead('test:session:me', fetcher);
  assert.equal(
    fetchCount,
    2,
    'invalidateAllCache_on_logout: cache sobreviveu ao logout e retornou dado do usuario anterior',
  );
  assert.deepEqual(afterLogout, { user: 'bob' });

  // 5. Expiracao de sessao por 401 via createSessionAwareFetch + createClearSessionHandler
  invalidateAllCache();
  let expiryFetchCount = 0;
  const expiryFetcher = async () => {
    expiryFetchCount += 1;
    return { user: expiryFetchCount === 1 ? 'alice' : 'bob' };
  };
  await cachedRead('test:session:expiry-unit', expiryFetcher);
  assert.equal(expiryFetchCount, 1);

  let expiredUnitCleared = false;
  const unitAwareFetch = createSessionAwareFetch(
    async () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }),
    createClearSessionHandler(() => {
      expiredUnitCleared = true;
    }),
  );
  await assert.rejects(
    () => unitAwareFetch('/api/fleet/vehicles', { method: 'GET' }),
    (err: unknown) => isAuthenticationExpiredError(err),
  );
  assert.equal(expiredUnitCleared, true);

  const afterUnitExpiry = await cachedRead('test:session:expiry-unit', expiryFetcher);
  assert.equal(
    expiryFetchCount,
    2,
    'invalidateAllCache_on_401_expiry: cache sobreviveu a expiracao por 401',
  );
  assert.deepEqual(afterUnitExpiry, { user: 'bob' });

  // 6. Integracao real no AuthProvider montado: 401 em rota protegida limpa o requestCache
  invalidateAllCache();
  const prevActEnv = (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
  const prevFetch = globalThis.fetch;
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

  let providerFetchCount = 0;
  const providerFetcher = async () => {
    providerFetchCount += 1;
    return { user: providerFetchCount === 1 ? 'alice' : 'bob' };
  };

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/auth/me')) {
      return new Response(
        JSON.stringify({
          user: {
            userId: 'u-alice',
            companyId: 'co-1',
            name: 'Alice',
            role: 'ADMIN',
            permissions: ['*'],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }) as typeof globalThis.fetch;

  let renderer: TestRenderer.ReactTestRenderer | null = null;
  try {
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(
          AuthProvider,
          null,
          React.createElement('div', { id: 'authed-child' }, 'ok'),
        ),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const before401 = await cachedRead('test:session:auth-provider-401', providerFetcher);
    assert.deepEqual(before401, { user: 'alice' });
    assert.equal(providerFetchCount, 1);

    await act(async () => {
      await assert.rejects(
        () => globalThis.fetch('/api/fleet/vehicles', { method: 'GET' }),
        (err: unknown) => isAuthenticationExpiredError(err),
      );
    });

    const after401 = await cachedRead('test:session:auth-provider-401', providerFetcher);
    assert.equal(
      providerFetchCount,
      2,
      'auth_provider_401_cache_leak: cache de Alice sobreviveu ao 401 no AuthProvider real',
    );
    assert.deepEqual(after401, { user: 'bob' });
  } finally {
    renderer?.unmount();
    globalThis.fetch = prevFetch;
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = prevActEnv;
  }

  console.log('PASS: executeLogout e expiracao por 401 no AuthProvider invalidam todo o requestCache');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
