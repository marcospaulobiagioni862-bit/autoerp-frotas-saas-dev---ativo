import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import express, { type NextFunction, type Request, type Response as ExpressResponse } from 'express';
import { createServer } from 'node:http';
import { sql } from 'drizzle-orm';
import { db } from '../../db';
import { UnitOfWork } from '../../db/uow';
import { registerAdminUserRoutes } from '../adminUserRoutes';
import { authenticateBearerPrincipal, type AuthenticatedPrincipal } from '../auth';
import { assertPermission, hasPermission, isAdminSubject, PermissionDeniedError } from '../permissionEnforcement';
import { PERMISSIONS_CATALOG, ROLE_COMPATIBILITY_GRANTS } from '../permissionsCatalog';
import { loadUserPermissionGrants } from '../userPermissionGrants';
import { renderHardenedSeedSql } from '../../../scripts/generatePermissionSeedSql';
import { issueSessionToken } from '../session';

const JWT_CFG = {
  secret: 'autoerp-ae31-permission-grants-regression-secret-32chars',
  issuer: 'autoerp-ae31-test',
  audience: 'autoerp-ae31-client',
};

function rowsOf(result: any): Record<string, any>[] {
  if (Array.isArray(result)) return result;
  return Array.isArray(result?.rows) ? result.rows : [];
}

async function execSqlStatements(sqlText: string): Promise<void> {
  const statements = sqlText
    .split(/;\s*(?:\r?\n|$)/)
    .map((chunk) =>
      chunk
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim()
    )
    .filter(Boolean);
  for (const stmt of statements) {
    await db.execute(sql.raw(stmt));
  }
}

async function setupSchemaAndMigrations(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS companies (
      id text PRIMARY KEY,
      name text NOT NULL,
      status text NOT NULL DEFAULT 'ACTIVE',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS users (
      id text PRIMARY KEY,
      company_id text NOT NULL,
      name text NOT NULL,
      email text NOT NULL UNIQUE,
      role text NOT NULL,
      phone text,
      avatar_url text,
      active boolean NOT NULL DEFAULT true,
      permissions text[],
      last_login_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS user_company_memberships (
      user_id text NOT NULL,
      company_id text NOT NULL,
      role text NOT NULL,
      permissions text[],
      active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, company_id)
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id text PRIMARY KEY,
      company_id text NOT NULL,
      user_id text,
      action text NOT NULL,
      entity_type text NOT NULL,
      entity_id text NOT NULL,
      changes text,
      timestamp timestamptz NOT NULL DEFAULT now(),
      correlation_id text,
      ip_address text
    )
  `);

  const m0098 = readFileSync(join(process.cwd(), 'drizzle/0098_user_permission_grants.sql'), 'utf8');
  const m0101 = readFileSync(join(process.cwd(), 'drizzle/0101_harden_user_permission_grants_seed.sql'), 'utf8');

  await db.execute(sql`
    INSERT INTO companies (id, name, status)
    VALUES ('ae31-co', 'AutoERP AE31 Co', 'ACTIVE')
    ON CONFLICT (id) DO NOTHING
  `);

  await db.execute(sql`
    INSERT INTO users (id, company_id, name, email, role, active, permissions) VALUES
      ('ae31-admin', 'ae31-co', 'Admin Principal', 'ae31-admin@test.local', 'ADMIN', true, ARRAY['*']),
      ('ae31-admin-flag', 'ae31-co', 'Admin Flag Only', 'ae31-flag@test.local', 'READONLY', true, ARRAY[]::text[]),
      ('ae31-admin-role-empty', 'ae31-co', 'Admin Role Empty', 'ae31-role-empty@test.local', 'ADMIN', true, ARRAY[]::text[]),
      ('ae31-oper-manage', 'ae31-co', 'Oper Manage Users', 'ae31-oper-manage@test.local', 'OPERATIONAL', true, ARRAY['MANAGE_USERS']),
      ('ae31-role-typo', 'ae31-co', 'Role Typo', 'ae31-typo@test.local', 'MANAGE_USERS', true, NULL),
      ('ae31-canary-empty', 'ae31-co', 'Canary Empty', 'ae31-canary@test.local', 'OPERATIONAL', true, ARRAY[]::text[]),
      ('ae31-user-a-fleet', 'ae31-co', 'User A', 'ae31-usera@test.local', 'OPERATIONAL', true, ARRAY['FLEET_READ']),
      ('ae31-debora-mgr', 'ae31-co', 'Debora Mgr', 'ae31-debora@test.local', 'MANAGER', true, ARRAY['VIEW_VEHICLE','VIEW_FINANCE','RECEIVABLE_MUTATE','PAYABLE_MUTATE']),
      ('ae31-op-null', 'ae31-co', 'I4A Operational A', 'ae31-opnull@test.local', 'OPERATIONAL', true, NULL),
      ('ae31-ro-null', 'ae31-co', 'I3 Readonly A', 'ae31-ronull@test.local', 'READONLY', true, NULL),
      ('ae31-mgr-null', 'ae31-co', 'Manager Null', 'ae31-mgrnull@test.local', 'MANAGER', true, NULL),
      ('ae31-target', 'ae31-co', 'Target User', 'ae31-target@test.local', 'OPERATIONAL', true, ARRAY['VIEW_VEHICLE'])
    ON CONFLICT (id) DO UPDATE SET
      role = EXCLUDED.role,
      active = EXCLUDED.active,
      permissions = EXCLUDED.permissions
  `);

  await db.execute(sql`
    INSERT INTO user_company_memberships (user_id, company_id, role, permissions, active) VALUES
      ('ae31-admin', 'ae31-co', 'ADMIN', ARRAY['*'], true),
      ('ae31-admin-flag', 'ae31-co', 'READONLY', ARRAY[]::text[], true),
      ('ae31-admin-role-empty', 'ae31-co', 'ADMIN', ARRAY[]::text[], true),
      ('ae31-oper-manage', 'ae31-co', 'OPERATIONAL', ARRAY['MANAGE_USERS'], true),
      ('ae31-role-typo', 'ae31-co', 'MANAGE_USERS', NULL, true),
      ('ae31-canary-empty', 'ae31-co', 'OPERATIONAL', ARRAY[]::text[], true),
      ('ae31-user-a-fleet', 'ae31-co', 'OPERATIONAL', ARRAY['FLEET_READ'], true),
      ('ae31-debora-mgr', 'ae31-co', 'MANAGER', ARRAY['VIEW_VEHICLE','VIEW_FINANCE','RECEIVABLE_MUTATE','PAYABLE_MUTATE'], true),
      ('ae31-op-null', 'ae31-co', 'OPERATIONAL', NULL, true),
      ('ae31-ro-null', 'ae31-co', 'READONLY', NULL, true),
      ('ae31-mgr-null', 'ae31-co', 'MANAGER', NULL, true),
      ('ae31-target', 'ae31-co', 'OPERATIONAL', ARRAY['VIEW_VEHICLE'], true)
    ON CONFLICT (user_id, company_id) DO UPDATE SET
      role = EXCLUDED.role,
      permissions = EXCLUDED.permissions,
      active = EXCLUDED.active
  `);

  await execSqlStatements(m0098);
  await db.execute(sql`UPDATE users SET is_admin = true WHERE id = 'ae31-admin-flag'`);
  await db.execute(sql`UPDATE users SET is_admin = false WHERE id = 'ae31-admin-role-empty'`);

  // Precedencia ANTES da 0101: mesmo com linhas migration_0098_seed vivas no banco,
  // loadUserPermissionGrants NAO pode sobrescrever permissions explicita (inclusive [])
  // nem confiar em seed 0098 para role desconhecido.
  const preCanary = await loadUserPermissionGrants(db, 'ae31-co', 'ae31-canary-empty', []);
  assert.deepEqual(preCanary, [], 'Pre-0101: canary com permissions=[] nao pode herdar grants do 0098');
  const preUserA = await loadUserPermissionGrants(db, 'ae31-co', 'ae31-user-a-fleet', ['FLEET_READ']);
  assert.deepEqual(preUserA, ['FLEET_READ'], 'Pre-0101: User A deve manter apenas FLEET_READ');
  assert.equal(
    hasPermission({ role: 'OPERATIONAL', isAdmin: false, permissions: preUserA }, 'vehicles.write'),
    false,
    'Pre-0101: User A com FLEET_READ nao pode ganhar vehicles.write do seed 0098'
  );
  const preDebora = await loadUserPermissionGrants(db, 'ae31-co', 'ae31-debora-mgr', ['VIEW_VEHICLE', 'VIEW_FINANCE']);
  assert.equal(
    hasPermission({ role: 'MANAGER', isAdmin: false, permissions: preDebora }, 'financial.reversal'),
    false,
    'Pre-0101: Debora sem estorno explicito nao pode ganhar financial.reversal do seed 0098'
  );
  const preTypo = await loadUserPermissionGrants(db, 'ae31-co', 'ae31-role-typo', null);
  assert.deepEqual(preTypo, [], 'Pre-0101: role desconhecido com permissions=null nao pode receber leitura do 0098');

  await execSqlStatements(m0101);
}

async function run(): Promise<void> {
  console.log('--- Starting permissionGrantsCatalogRegression ---');
  await setupSchemaAndMigrations();

  // 1. Catálogo de permissões
  assert.ok(PERMISSIONS_CATALOG.length >= 25, 'Catálogo deve conter as permissões recurso.acao');
  assert.ok(PERMISSIONS_CATALOG.some((p) => p.key === 'financial.reversal'), 'Catálogo deve incluir financial.reversal');
  assert.ok(PERMISSIONS_CATALOG.some((p) => p.key === 'admin.users.write'), 'Catálogo deve incluir admin.users.write');

  // 2. Flag isAdmin independente de grant & ADMIN sem curinga (*) com permissions=[]
  assert.equal(isAdminSubject({ role: 'READONLY', isAdmin: true, permissions: [] }), true, 'isAdmin=true deve garantir acesso admin');
  assert.equal(hasPermission({ role: 'READONLY', isAdmin: true, permissions: [] }, 'financial.reversal'), true, 'isAdmin=true deve passar qualquer permissão');
  assert.equal(
    hasPermission({ role: 'ADMIN', isAdmin: false, permissions: [] }, 'financial.reversal'),
    true,
    'ADMIN sem curinga e com permissions=[] deve continuar admin'
  );

  // 3. Enforcement granular, fail-closed e MANAGE_USERS como permissão (não role)
  assert.equal(hasPermission({ role: 'READONLY', isAdmin: false, permissions: [] }, 'financial.reversal'), false, 'READONLY sem grant não deve ter financial.reversal');
  assert.equal(hasPermission({ role: 'OPERATIONAL', isAdmin: false, permissions: [] }, 'vehicles.write'), false, 'OPERATIONAL com permissions=[] deve falhar fechado');
  assert.equal(hasPermission({ role: 'OPERATIONAL', isAdmin: false, permissions: ['MANAGE_USERS'] }, 'admin.users.write'), true, 'OPERATIONAL com permissao MANAGE_USERS deve permitir admin.users.write');
  assert.equal(hasPermission({ role: 'MANAGE_USERS', isAdmin: false, permissions: [] }, 'admin.users.write'), false, 'Role literal MANAGE_USERS sem permissao deve negar acesso');
  assert.equal(hasPermission({ role: 'READONLY', isAdmin: false, permissions: ['financial.reversal'] }, 'financial.reversal'), true, 'Grant explícito deve conceder acesso');
  assert.throws(() => assertPermission({ role: 'READONLY', isAdmin: false, permissions: [] }, 'admin.users.write'), PermissionDeniedError);

  // 4. Hardening da migration 0101 + fonte unica de verdade TS <-> SQL
  const sqlOnDisk = readFileSync(join(process.cwd(), 'drizzle/0101_harden_user_permission_grants_seed.sql'), 'utf8');
  assert.equal(sqlOnDisk, renderHardenedSeedSql(), '0101 SQL deve bater exatamente com o gerador de permissionsCatalog.ts');

  const seed0098Leftovers = rowsOf(await db.execute(sql`SELECT count(*)::int AS cnt FROM user_permission_grants WHERE granted_by = 'migration_0098_seed'`));
  assert.equal(seed0098Leftovers[0]?.cnt, 0, 'Migration 0101 deve remover todas as linhas migration_0098_seed');

  const typoGrants = rowsOf(await db.execute(sql`SELECT permission FROM user_permission_grants WHERE user_id = 'ae31-role-typo'`));
  assert.equal(typoGrants.length, 0, 'Migration 0101 deve remover grants permissivos do ramo ELSE para role desconhecido');
  const canaryGrants = rowsOf(await db.execute(sql`SELECT permission FROM user_permission_grants WHERE user_id = 'ae31-canary-empty'`));
  assert.equal(canaryGrants.length, 0, 'Migration 0101 deve preservar 0 grants para usuário com permissions=[]');

  const opNullGrants = await loadUserPermissionGrants(db, 'ae31-co', 'ae31-op-null', null);
  assert.deepEqual(
    opNullGrants.sort(),
    [...ROLE_COMPATIBILITY_GRANTS.OPERATIONAL].sort(),
    'OPERATIONAL com permissions=null apos 0101 deve receber exatamente ROLE_COMPATIBILITY_GRANTS.OPERATIONAL'
  );
  const roNullGrants = await loadUserPermissionGrants(db, 'ae31-co', 'ae31-ro-null', null);
  assert.deepEqual(
    roNullGrants.sort(),
    [...ROLE_COMPATIBILITY_GRANTS.READONLY].sort(),
    'READONLY com permissions=null apos 0101 deve receber exatamente ROLE_COMPATIBILITY_GRANTS.READONLY'
  );
  const mgrNullGrants = await loadUserPermissionGrants(db, 'ae31-co', 'ae31-mgr-null', null);
  assert.equal(mgrNullGrants.includes('vehicles.delete'), false, 'MANAGER sem explicitos nao pode receber vehicles.delete');

  const userAPost = await loadUserPermissionGrants(db, 'ae31-co', 'ae31-user-a-fleet', ['FLEET_READ']);
  assert.deepEqual(userAPost, ['FLEET_READ'], 'User A apos 0101 deve manter apenas FLEET_READ');
  const deboraPost = await loadUserPermissionGrants(db, 'ae31-co', 'ae31-debora-mgr', ['VIEW_VEHICLE', 'VIEW_FINANCE', 'RECEIVABLE_MUTATE', 'PAYABLE_MUTATE']);
  assert.equal(deboraPost.includes('financial.reversal'), false, 'Debora apos 0101 nao pode receber financial.reversal');

  // 5. Servidor Express REAL com JWT + PostgresUserRepository.findById (isAdmin + user_permission_grants)
  const app = express();
  app.use(express.json());
  app.use(async (req: Request, _res: ExpressResponse, next: NextFunction) => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    if (authHeader) {
      try {
        (req as Request & { principal?: AuthenticatedPrincipal }).principal = await authenticateBearerPrincipal(
          authHeader,
          JWT_CFG,
          async (userId, verifiedCompanyId) =>
            await UnitOfWork.run(verifiedCompanyId, async (tx) => await tx.getUserRepo().findById(userId))
        );
      } catch {
        // Deixa principal indefinido para rota responder 401
      }
    }
    next();
  });
  registerAdminUserRoutes(app);

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  const bearer = async (userId: string): Promise<string> => {
    const token = await issueSessionToken({ userId, companyId: 'ae31-co' }, JWT_CFG, 300);
    return `Bearer ${token}`;
  };

  try {
    // 5.1 Sem auth -> 401
    const unauthRes = await fetch(`${baseUrl}/api/admin/permissions/catalog`);
    assert.equal(unauthRes.status, 401, 'Sem autenticação deve retornar 401');

    // 5.2 Canary vazio -> 403
    const canaryRes = await fetch(`${baseUrl}/api/admin/permissions/catalog`, {
      headers: { authorization: await bearer('ae31-canary-empty') },
    });
    assert.equal(canaryRes.status, 403, 'OPERATIONAL com permissions=[] deve retornar 403');

    // 5.3 Role desconhecido 'MANAGE_USERS' sem permissão -> 403
    const typoRes = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { authorization: await bearer('ae31-role-typo') },
    });
    assert.equal(typoRes.status, 403, 'Role desconhecido MANAGE_USERS sem grants deve retornar 403');

    // 5.4 OPERATIONAL com permissão MANAGE_USERS -> 200 em GET /api/admin/users, mas 403 em PUT grants (assertCanGrantPrivilege)
    const operManageAuth = await bearer('ae31-oper-manage');
    const operListRes = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { authorization: operManageAuth },
    });
    assert.equal(operListRes.status, 200, 'OPERATIONAL com permissao MANAGE_USERS deve acessar GET /api/admin/users');

    const operEscalateRes = await fetch(`${baseUrl}/api/admin/users/ae31-target/grants`, {
      method: 'PUT',
      headers: { authorization: operManageAuth, 'content-type': 'application/json' },
      body: JSON.stringify({ permissions: ['*'] }),
    });
    assert.equal(operEscalateRes.status, 403, 'OPERATIONAL com MANAGE_USERS nao pode conceder grants');

    // 5.5 ADMIN sem curinga (*) e com permissions=[] -> 200
    const adminEmptyRes = await fetch(`${baseUrl}/api/admin/permissions/catalog`, {
      headers: { authorization: await bearer('ae31-admin-role-empty') },
    });
    assert.equal(adminEmptyRes.status, 200, 'ADMIN sem curinga e com permissions=[] deve continuar acessando catálogo');

    // 5.6 is_admin=true vindo do banco com role READONLY e grants vazios -> 200 via JWT real
    const flagAuth = await bearer('ae31-admin-flag');
    const flagCatalogRes = await fetch(`${baseUrl}/api/admin/permissions/catalog`, {
      headers: { authorization: flagAuth },
    });
    assert.equal(
      flagCatalogRes.status,
      200,
      'JWT principal deve preservar users.is_admin=true mesmo com role READONLY e grants vazios'
    );
    const catalogBody = (await flagCatalogRes.json()) as { items: Array<{ key: string }> };
    assert.equal(catalogBody.items.length, PERMISSIONS_CATALOG.length, 'Rota deve retornar todo o catálogo');

    // 5.7 PUT e GET /api/admin/users/:id/grants persistindo e lendo de user_permission_grants
    const putGrantsRes = await fetch(`${baseUrl}/api/admin/users/ae31-target/grants`, {
      method: 'PUT',
      headers: { authorization: flagAuth, 'content-type': 'application/json' },
      body: JSON.stringify({ permissions: ['financial.read', 'reports.read'] }),
    });
    assert.equal(putGrantsRes.status, 200, 'isAdmin=true deve conseguir gravar grants em /api/admin/users/:id/grants');

    const dbGrantRows = rowsOf(
      await db.execute(sql`SELECT permission FROM user_permission_grants WHERE company_id = 'ae31-co' AND user_id = 'ae31-target' ORDER BY permission`)
    );
    assert.deepEqual(
      dbGrantRows.map((r) => r.permission),
      ['financial.read', 'reports.read'],
      'PUT /grants deve persistir diretamente na tabela user_permission_grants'
    );

    const getGrantsRes = await fetch(`${baseUrl}/api/admin/users/ae31-target/grants`, {
      headers: { authorization: flagAuth },
    });
    assert.equal(getGrantsRes.status, 200, 'GET /grants deve retornar 200');
    const getGrantsBody = (await getGrantsRes.json()) as { permissions: string[] };
    assert.deepEqual(getGrantsBody.permissions.sort(), ['financial.read', 'reports.read']);

    // Revalidar via authenticateBearerPrincipal que o target agora recebe exatamente os grants do banco
    const targetLoaded = await authenticateBearerPrincipal(
      await bearer('ae31-target'),
      JWT_CFG,
      async (userId, verifiedCompanyId) =>
        await UnitOfWork.run(verifiedCompanyId, async (tx) => await tx.getUserRepo().findById(userId))
    );
    assert.deepEqual(targetLoaded.permissions.sort(), ['financial.read', 'reports.read']);

    // Revogar todos os grants -> 0 linhas em user_permission_grants e fail-closed
    const revokeRes = await fetch(`${baseUrl}/api/admin/users/ae31-target/grants`, {
      method: 'PUT',
      headers: { authorization: flagAuth, 'content-type': 'application/json' },
      body: JSON.stringify({ permissions: [] }),
    });
    assert.equal(revokeRes.status, 200, 'Revogação completa de grants deve retornar 200');
    const afterRevokeRows = rowsOf(
      await db.execute(sql`SELECT permission FROM user_permission_grants WHERE company_id = 'ae31-co' AND user_id = 'ae31-target'`)
    );
    assert.equal(afterRevokeRows.length, 0, 'Revogação deve limpar tabela user_permission_grants');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log('permissionGrantsCatalogRegression PASSED');
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
