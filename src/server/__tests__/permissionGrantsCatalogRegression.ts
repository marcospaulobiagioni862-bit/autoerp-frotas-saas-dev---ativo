import assert from 'node:assert/strict';
import express, { type NextFunction, type Request, type Response as ExpressResponse } from 'express';
import { createServer } from 'node:http';
import { registerAdminUserRoutes } from '../adminUserRoutes';
import { assertPermission, hasPermission, isAdminSubject, PermissionDeniedError } from '../permissionEnforcement';
import { PERMISSIONS_CATALOG } from '../permissionsCatalog';
import type { AuthenticatedPrincipal } from '../auth';

async function run(): Promise<void> {
  console.log('--- Starting permissionGrantsCatalogRegression ---');

  // 1. Catálogo de permissões
  assert.ok(PERMISSIONS_CATALOG.length >= 25, 'Catálogo deve conter as permissões recurso.acao');
  assert.ok(PERMISSIONS_CATALOG.some((p) => p.key === 'financial.reversal'), 'Catálogo deve incluir financial.reversal');
  assert.ok(PERMISSIONS_CATALOG.some((p) => p.key === 'admin.users.write'), 'Catálogo deve incluir admin.users.write');

  // 2. Flag isAdmin independente de grant
  assert.equal(isAdminSubject({ role: 'READONLY', isAdmin: true, permissions: [] }), true, 'isAdmin=true deve garantir acesso admin');
  assert.equal(hasPermission({ role: 'READONLY', isAdmin: true, permissions: [] }, 'financial.reversal'), true, 'isAdmin=true deve passar qualquer permissão');

  // 3. Enforcement granular e fail-closed
  assert.equal(hasPermission({ role: 'READONLY', isAdmin: false, permissions: [] }, 'financial.reversal'), false, 'READONLY sem grant não deve ter financial.reversal');
  assert.equal(hasPermission({ role: 'READONLY', isAdmin: false, permissions: ['financial.reversal'] }, 'financial.reversal'), true, 'Grant explícito deve conceder acesso');
  assert.throws(() => assertPermission({ role: 'READONLY', isAdmin: false, permissions: [] }, 'admin.users.write'), PermissionDeniedError);

  // 4. Rota GET /api/admin/permissions/catalog com Express real
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: ExpressResponse, next: NextFunction) => {
    const headerRole = req.headers['x-test-role'];
    if (typeof headerRole === 'string') {
      (req as Request & { principal?: AuthenticatedPrincipal }).principal = {
        userId: 'test-admin',
        companyId: 'test-company',
        role: headerRole,
        name: 'Test Admin',
        permissions: headerRole === 'ADMIN' ? ['*'] : [],
      };
    }
    next();
  });
  registerAdminUserRoutes(app);

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const unauthRes = await fetch(`${baseUrl}/api/admin/permissions/catalog`);
    assert.equal(unauthRes.status, 401, 'Sem autenticação deve retornar 401');

    const forbiddenRes = await fetch(`${baseUrl}/api/admin/permissions/catalog`, {
      headers: { 'x-test-role': 'READONLY' },
    });
    assert.equal(forbiddenRes.status, 403, 'READONLY sem grant deve retornar 403');

    const okRes = await fetch(`${baseUrl}/api/admin/permissions/catalog`, {
      headers: { 'x-test-role': 'ADMIN' },
    });
    assert.equal(okRes.status, 200, 'ADMIN deve retornar 200 no catálogo');
    const body = (await okRes.json()) as { items: Array<{ key: string }> };
    assert.equal(body.items.length, PERMISSIONS_CATALOG.length, 'Rota deve retornar todo o catálogo');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log('permissionGrantsCatalogRegression PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
