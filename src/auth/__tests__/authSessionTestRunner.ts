import {
  AuthLoginError,
  createAuthSessionClient,
  mapTrustedServerPrincipal,
  resolveEmbeddedAuthUser,
} from '../../hooks/useAuth';
import { resolveLoginErrorMessage } from '../../components/auth/LoginView';
import {
  createSessionAwareFetch,
  isAuthenticationExpiredError,
} from '../sessionExpiry';

interface AuthSessionTestResult {
  id: string;
  name: string;
  passed: boolean;
  error?: string;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function expectRejected(action: () => Promise<unknown>): Promise<void> {
  let rejected = false;
  try {
    await action();
  } catch {
    rejected = true;
  }
  if (!rejected) {
    throw new Error('Expected operation to be rejected');
  }
}

export class AuthSessionTestRunner {
  static async runAllTests(): Promise<{
    total: number;
    passed: number;
    failed: number;
    tests: AuthSessionTestResult[];
  }> {
    const tests: AuthSessionTestResult[] = [];
    const run = async (id: string, name: string, action: () => Promise<void>) => {
      try {
        await action();
        tests.push({ id, name, passed: true });
      } catch (error) {
        tests.push({
          id,
          name,
          passed: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    };

    const principal = {
      userId: 'server-user-1',
      companyId: 'company-1',
      name: 'Server User',
      role: 'ADMIN',
      permissions: ['*'],
    };

    await run('AS01', 'Trusted server principal maps to compatible AuthUser', async () => {
      const user = mapTrustedServerPrincipal(principal);
      if (!user || user.id !== principal.userId || user.userId !== principal.userId) {
        throw new Error('Trusted principal mapping failed');
      }
      if (user.active !== true || user.companyId !== principal.companyId) {
        throw new Error('Mapped AuthUser lost trusted principal properties');
      }
    });

    await run('AS02', 'Malformed server principal is rejected', async () => {
      const invalidPrincipals = [
        null,
        {},
        { ...principal, userId: '' },
        { ...principal, companyId: '' },
        { ...principal, permissions: ['*', ''] },
        { ...principal, permissions: 'all' },
      ];
      for (const value of invalidPrincipals) {
        if (mapTrustedServerPrincipal(value) !== null) {
          throw new Error('Malformed principal was accepted');
        }
      }
    });

    await run('AS03', 'Session restore uses credentials include and returns trusted user', async () => {
      let seenInput = '';
      let seenInit: RequestInit | undefined;
      const client = createAuthSessionClient(async (input, init) => {
        seenInput = String(input);
        seenInit = init;
        return jsonResponse({ user: principal });
      });

      const user = await client.restore();
      if (!user || user.userId !== principal.userId) {
        throw new Error('Session restore did not return trusted user');
      }
      if (seenInput !== '/api/auth/me' || seenInit?.method !== 'GET' || seenInit?.credentials !== 'include') {
        throw new Error('Session restore did not use secure cookie transport');
      }
    });

    await run('AS04', '401 session restore returns unauthenticated without fallback', async () => {
      const client = createAuthSessionClient(async () => jsonResponse({ error: 'Unauthorized' }, 401));
      if ((await client.restore()) !== null) {
        throw new Error('401 session restore produced an authenticated user');
      }
      if (resolveEmbeddedAuthUser(false) !== null) {
        throw new Error('Production fallback principal was available');
      }
    });

    await run('AS05', 'Login normalizes identity and uses credentials include without token storage', async () => {
      let seenInit: RequestInit | undefined;
      const client = createAuthSessionClient(async (input, init) => {
        if (String(input) !== '/api/auth/login') {
          throw new Error('Unexpected login endpoint');
        }
        seenInit = init;
        return jsonResponse({ user: principal, expiresInSeconds: 900 });
      });

      const user = await client.login({
        companyDocument: ' 12345678000199 ',
        email: ' USER@EXAMPLE.COM ',
        password: 'Secret-Passphrase-2026',
      });
      if (user.userId !== principal.userId || seenInit?.credentials !== 'include' || seenInit?.method !== 'POST') {
        throw new Error('Login did not use secure session transport');
      }

      const body = JSON.parse(String(seenInit?.body));
      if (body.companyDocument !== '12345678000199' || body.email !== 'user@example.com') {
        throw new Error('Login identity was not normalized');
      }
      if (body.password !== 'Secret-Passphrase-2026') {
        throw new Error('Login password changed unexpectedly before transport');
      }
    });

    await run('AS06', 'Failed login never returns an authenticated user', async () => {
      const client = createAuthSessionClient(async () => jsonResponse({ error: 'E-mail ou senha incorretos.' }, 401));
      await expectRejected(() => client.login({
        companyDocument: '123',
        email: 'missing@example.com',
        password: 'Wrong-Passphrase-2026',
      }));
    });

    await run('AS07', 'Logout calls server with credentials include', async () => {
      let seenInput = '';
      let seenInit: RequestInit | undefined;
      const client = createAuthSessionClient(async (input, init) => {
        seenInput = String(input);
        seenInit = init;
        return new Response(null, { status: 204 });
      });
      await client.logout();
      if (seenInput !== '/api/auth/logout' || seenInit?.method !== 'POST' || seenInit?.credentials !== 'include') {
        throw new Error('Logout did not clear the server cookie through secure transport');
      }
    });

    await run('AS08', 'Invalid successful response fails closed', async () => {
      const client = createAuthSessionClient(async () => jsonResponse({ user: { role: 'ADMIN' } }, 200));
      await expectRejected(() => client.restore());
    });

    await run('AS09', 'Protected API 401 expires once and is never retried', async () => {
      let fetchCalls = 0;
      let invalidations = 0;
      const sessionAwareFetch = createSessionAwareFetch(
        async () => {
          fetchCalls += 1;
          return jsonResponse({ error: 'Unauthorized: Invalid or inactive authentication' }, 401);
        },
        () => {
          invalidations += 1;
        }
      );

      let caught: unknown;
      try {
        await sessionAwareFetch('/api/finance/receivables', { method: 'GET' });
      } catch (error) {
        caught = error;
      }

      if (!isAuthenticationExpiredError(caught)) {
        throw new Error('Protected 401 did not produce the authentication-expired signal');
      }
      if (fetchCalls !== 1 || invalidations !== 1) {
        throw new Error('Protected 401 was retried or invalidated more than once');
      }

      try {
        await sessionAwareFetch('/api/finance/payables', { method: 'GET' });
      } catch (error) {
        if (!isAuthenticationExpiredError(error)) throw error;
      }
      if (Number(fetchCalls) !== 2 || invalidations !== 1) {
        throw new Error('Concurrent expired requests did not converge to one invalidation');
      }
    });

    await run('AS10', 'Authentication endpoint 401 is not reclassified as session expiry', async () => {
      let invalidations = 0;
      const sessionAwareFetch = createSessionAwareFetch(
        async () => jsonResponse({ error: 'E-mail ou senha incorretos.' }, 401),
        () => {
          invalidations += 1;
        }
      );

      const response = await sessionAwareFetch('/api/auth/login', { method: 'POST' });
      if (response.status !== 401 || invalidations !== 0) {
        throw new Error('Login failure was incorrectly treated as an expired authenticated session');
      }
    });

    await run('AS11', 'Login client preserves HTTP status and ratelimit-reset in AuthLoginError', async () => {
      const credentials = { email: 'user@example.com', password: 'Wrong-Password' };

      const client401 = createAuthSessionClient(async () => jsonResponse({ error: 'Unauthorized' }, 401));
      let err401: unknown;
      try {
        await client401.login(credentials);
      } catch (err) {
        err401 = err;
      }
      if (!(err401 instanceof AuthLoginError) || err401.status !== 401 || err401.retryAfterSeconds !== null) {
        throw new Error('Expected AuthLoginError(401, null) for 401 response');
      }

      const client429 = createAuthSessionClient(async () => new Response(
        JSON.stringify({ error: 'Muitas tentativas' }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'RateLimit-Reset': '420',
          },
        }
      ));
      let err429: unknown;
      try {
        await client429.login(credentials);
      } catch (err) {
        err429 = err;
      }
      if (!(err429 instanceof AuthLoginError) || err429.status !== 429 || err429.retryAfterSeconds !== 420) {
        throw new Error('Expected AuthLoginError(429, 420) when RateLimit-Reset header is present');
      }

      const client500 = createAuthSessionClient(async () => jsonResponse({ error: 'DB_CONN_REFUSED' }, 500));
      let err500: unknown;
      try {
        await client500.login(credentials);
      } catch (err) {
        err500 = err;
      }
      if (!(err500 instanceof AuthLoginError) || err500.status !== 500 || err500.retryAfterSeconds !== null) {
        throw new Error('Expected AuthLoginError(500, null) for 500 response');
      }
    });

    await run('AS12', 'resolveLoginErrorMessage differentiates 401, 429, 500 and network errors without leaking internals', async () => {
      const msg401 = resolveLoginErrorMessage(new AuthLoginError(401), 'login');
      const msg429WithReset = resolveLoginErrorMessage(new AuthLoginError(429, 420), 'login');
      const msg429NoReset = resolveLoginErrorMessage(new AuthLoginError(429, null), 'login');
      const msg500 = resolveLoginErrorMessage(new AuthLoginError(500), 'login');
      const msgNet = resolveLoginErrorMessage(new TypeError('Failed to fetch: ECONNREFUSED 127.0.0.1:5432'), 'login');

      if (!msg401.includes('E-mail ou senha incorretos')) {
        throw new Error(`Unexpected 401 message: ${msg401}`);
      }
      if (!msg429WithReset.includes('Muitas tentativas') || !msg429WithReset.includes('7 minutos')) {
        throw new Error(`Unexpected 429-with-reset message: ${msg429WithReset}`);
      }
      if (!msg429NoReset.includes('Muitas tentativas') || !msg429NoReset.includes('alguns minutos')) {
        throw new Error(`Unexpected 429-no-reset message: ${msg429NoReset}`);
      }
      if (!msg500.includes('Não conseguimos falar com o servidor')) {
        throw new Error(`Unexpected 500 message: ${msg500}`);
      }
      if (!msgNet.includes('Não conseguimos falar com o servidor') || msgNet.includes('ECONNREFUSED')) {
        throw new Error(`Unexpected network message or internal leak: ${msgNet}`);
      }
      if (msg401 === msg429NoReset || msg401 === msg500 || msg429NoReset === msg500) {
        throw new Error('401, 429 and 500 must render distinct user-facing messages');
      }
    });

    await run('AS13', 'resolveLoginErrorMessage also differentiates 429, 500 and network errors on company selection', async () => {
      const msg429 = resolveLoginErrorMessage(new AuthLoginError(429, 60), 'company-selection');
      const msg500 = resolveLoginErrorMessage(new AuthLoginError(503), 'company-selection');
      const msgNet = resolveLoginErrorMessage(new Error('Network down'), 'company-selection');
      const msg403 = resolveLoginErrorMessage(new AuthLoginError(403), 'company-selection');

      if (!msg429.includes('Muitas tentativas') || !msg429.includes('1 minuto')) {
        throw new Error(`Unexpected company-selection 429 message: ${msg429}`);
      }
      if (!msg500.includes('Não conseguimos falar com o servidor')) {
        throw new Error(`Unexpected company-selection 500 message: ${msg500}`);
      }
      if (!msgNet.includes('Não conseguimos falar com o servidor') || msgNet.includes('Network down')) {
        throw new Error(`Unexpected company-selection network message: ${msgNet}`);
      }
      if (!msg403.includes('empresa selecionada')) {
        throw new Error(`Unexpected company-selection 403 message: ${msg403}`);
      }
    });

    const passed = tests.filter((test) => test.passed).length;
    return {
      total: tests.length,
      passed,
      failed: tests.length - passed,
      tests,
    };
  }
}
