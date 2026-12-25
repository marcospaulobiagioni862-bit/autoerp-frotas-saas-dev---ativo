/**
 * PH-375 — Suite de verificacao HTTP real contra server.ts + PGlite descartavel.
 *
 * Cobre:
 * - A1_LOGIN_SUCCESS: grava 1 linha SUCCESS em auth_access_logs e atualiza users.last_login_at
 * - A2_INVALID_PASSWORD: grava 1 linha INVALID_CREDENTIALS, mantem last_login_at intacto e zero segredo
 * - A3_INACTIVE_USER: grava INACTIVE_USER mantendo HTTP 401 generico
 * - A4_UNKNOWN_COMPANY: grava UNKNOWN_COMPANY com company_id NULL mantendo HTTP 401 generico
 * - A5_LOGOUT_AUDITED: grava LOGOUT com company_id/user_id extraidos do cookie de sessao
 * - A6_SECOND_LOGIN_PRESERVES_HISTORY: segundo login consecutivo soma +1 linha sem duplicar nem sobrescrever
 * - A7_ADMIN_API_AND_TENANT_ISOLATION: GET /api/admin/users traz lastLoginAt; GET /api/admin/access-logs
 *   isola estritamente por tenant, barra OPERATIONAL (403) e anonimo (401)
 * - A8_BLAST_RADIUS_ZERO: falha no banco ao auditar nunca derruba o fluxo de login/logout
 * - A9_LGPD_180D_RETENTION_PURGE: expurgo remove registros > 180 dias e preserva recentes
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

process.env.USE_PGLITE = 'true';
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'development';
process.env.ALLOW_MOCK_AUTH = 'false';
process.env.JWT_SECRET = 'ph375-test-jwt-secret-key-min-32-chars!!';
process.env.JWT_ISSUER = 'autoerp-ph375-test';
process.env.JWT_AUDIENCE = 'autoerp-ph375-users';
process.env.PORT = String(23750 + Math.floor(Math.random() * 500));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const COMPANY_A = 'co-ph375-a';
const COMPANY_B = 'co-ph375-b';
const ADMIN_A_ID = 'us-ph375-admin-a';
const OP_A_ID = 'us-ph375-op-a';
const INACTIVE_A_ID = 'us-ph375-inactive-a';
const ADMIN_B_ID = 'us-ph375-admin-b';

const ADMIN_A_EMAIL = 'admin.a@ph375.local';
const OP_A_EMAIL = 'operador.a@ph375.local';
const INACTIVE_A_EMAIL = 'inativo.a@ph375.local';
const ADMIN_B_EMAIL = 'admin.b@ph375.local';
const PASSWORD_VALID = 'SenhaForte-PH375-2026!';
const PASSWORD_WRONG = 'SenhaErrada-NaoDeveVazar-999!';

const { db } = await import('../../db/index.js');
const { sql, eq } = await import('drizzle-orm');
const { users } = await import('../../db/schema.js');
const { authAccessLogs } = await import('../../db/authSchema.js');
const { hashPassword } = await import('../password.js');
const {
  AUTH_ACCESS_LOG_RETENTION_DAYS,
  purgeExpiredAuthAccessLogs,
  recordAuthAccessEvent,
} = await import('../authAccessAudit.js');

// 1. Aplica migrations reais de drizzle/ (incluindo 0097)
let aplicadas = 0;
let aplicou0097 = false;
for (const arquivo of readdirSync('drizzle').filter((nome) => nome.endsWith('.sql')).sort()) {
  try {
    await db.$client.exec(readFileSync(`drizzle/${arquivo}`, 'utf8'));
    aplicadas += 1;
    if (arquivo.startsWith('0097_')) aplicou0097 = true;
  } catch (err) {
    if (arquivo.startsWith('0097_')) {
      throw new Error(`Migration 0097 falhou no PGlite: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
assert.ok(aplicadas >= 50, `apenas ${aplicadas} migrations aplicadas; banco insuficiente`);
assert.equal(aplicou0097, true, 'Migration 0097_auth_access_logs_and_last_login.sql deve ser aplicada');
await db.execute(sql`CREATE OR REPLACE FUNCTION pg_advisory_xact_lock(bigint) RETURNS void LANGUAGE SQL AS 'SELECT NULL::void'`);

// 2. Fixture multi-tenant minima em banco descartavel
const passwordHash = await hashPassword(PASSWORD_VALID);
await db.execute(sql`INSERT INTO companies (id, name, document, status) VALUES (${COMPANY_A}, 'Locadora A PH-375', '11111111000101', 'ACTIVE')`);
await db.execute(sql`INSERT INTO companies (id, name, document, status) VALUES (${COMPANY_B}, 'Locadora B PH-375', '22222222000102', 'ACTIVE')`);

await db.execute(sql`INSERT INTO users (id, company_id, name, email, role, active, permissions) VALUES (${ADMIN_A_ID}, ${COMPANY_A}, 'Admin A', ${ADMIN_A_EMAIL}, 'ADMIN', true, ARRAY['*'])`);
await db.execute(sql`INSERT INTO users (id, company_id, name, email, role, active, permissions) VALUES (${OP_A_ID}, ${COMPANY_A}, 'Operador A', ${OP_A_EMAIL}, 'OPERATIONAL', true, ARRAY['FLEET_READ'])`);
await db.execute(sql`INSERT INTO users (id, company_id, name, email, role, active, permissions) VALUES (${INACTIVE_A_ID}, ${COMPANY_A}, 'Inativo A', ${INACTIVE_A_EMAIL}, 'OPERATIONAL', false, ARRAY['FLEET_READ'])`);
await db.execute(sql`INSERT INTO users (id, company_id, name, email, role, active, permissions) VALUES (${ADMIN_B_ID}, ${COMPANY_B}, 'Admin B', ${ADMIN_B_EMAIL}, 'ADMIN', true, ARRAY['*'])`);

await db.execute(sql`INSERT INTO user_credentials (user_id, password_hash) VALUES (${ADMIN_A_ID}, ${passwordHash})`);
await db.execute(sql`INSERT INTO user_credentials (user_id, password_hash) VALUES (${OP_A_ID}, ${passwordHash})`);
await db.execute(sql`INSERT INTO user_credentials (user_id, password_hash) VALUES (${INACTIVE_A_ID}, ${passwordHash})`);
await db.execute(sql`INSERT INTO user_credentials (user_id, password_hash) VALUES (${ADMIN_B_ID}, ${passwordHash})`);

await db.execute(sql`INSERT INTO user_company_memberships (user_id, company_id, role, permissions, active) VALUES (${ADMIN_A_ID}, ${COMPANY_A}, 'ADMIN', ARRAY['*'], true)`);
await db.execute(sql`INSERT INTO user_company_memberships (user_id, company_id, role, permissions, active) VALUES (${OP_A_ID}, ${COMPANY_A}, 'OPERATIONAL', ARRAY['FLEET_READ'], true)`);
await db.execute(sql`INSERT INTO user_company_memberships (user_id, company_id, role, permissions, active) VALUES (${INACTIVE_A_ID}, ${COMPANY_A}, 'OPERATIONAL', ARRAY['FLEET_READ'], true)`);
await db.execute(sql`INSERT INTO user_company_memberships (user_id, company_id, role, permissions, active) VALUES (${ADMIN_B_ID}, ${COMPANY_B}, 'ADMIN', ARRAY['*'], true)`);

// 3. Sobe o server.ts real
await import('../../../server.js');
for (let tentativa = 0; tentativa < 60; tentativa += 1) {
  try {
    const ping = await fetch(`${BASE}/api/auth/me`);
    if (ping.status === 401 || ping.status === 200) break;
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function extractCookiePair(response: Response): string {
  const raw = response.headers.get('set-cookie') || '';
  const match = raw.match(/autoerp_session=[^;]+/);
  return match ? match[0] : '';
}

console.log(`--- PH-375: suite HTTP real contra server.ts (${aplicadas} migrations reais, PGlite) ---`);

// A1_LOGIN_SUCCESS
const loginOkRes = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'user-agent': 'PH375-Audit-Agent/1.0',
    'x-forwarded-for': '203.0.113.42',
    'x-request-id': 'corr-ph375-a1',
  },
  body: JSON.stringify({ email: ADMIN_A_EMAIL, password: PASSWORD_VALID }),
});
assert.equal(loginOkRes.status, 200, 'A1_LOGIN_SUCCESS: login valido deve responder 200');
const adminACookie = extractCookiePair(loginOkRes);
assert.ok(adminACookie.startsWith('autoerp_session='), 'A1_LOGIN_SUCCESS: cookie de sessao deve ser emitido');

const logsAfterA1 = await db.select().from(authAccessLogs);
assert.equal(logsAfterA1.length, 1, 'A1_LOGIN_SUCCESS: deve gravar exatamente 1 linha em auth_access_logs');
assert.equal(logsAfterA1[0].resultado, 'SUCCESS', 'A1_LOGIN_SUCCESS: resultado deve ser SUCCESS');
assert.equal(logsAfterA1[0].companyId, COMPANY_A, 'A1_LOGIN_SUCCESS: company_id deve ser da empresa A');
assert.equal(logsAfterA1[0].userId, ADMIN_A_ID, 'A1_LOGIN_SUCCESS: user_id deve ser do admin A');
assert.equal(logsAfterA1[0].emailTentado, ADMIN_A_EMAIL, 'A1_LOGIN_SUCCESS: email_tentado deve corresponder');
assert.equal(logsAfterA1[0].ipAddress, '203.0.113.42', 'A1_LOGIN_SUCCESS: ip_address deve ser capturado');
assert.equal(logsAfterA1[0].userAgent, 'PH375-Audit-Agent/1.0', 'A1_LOGIN_SUCCESS: user_agent deve ser capturado');
assert.ok(logsAfterA1[0].correlationId, 'A1_LOGIN_SUCCESS: correlation_id deve ser preenchido');

const [adminARowAfterA1] = await db.select().from(users).where(eq(users.id, ADMIN_A_ID));
assert.ok(adminARowAfterA1?.lastLoginAt, 'A1_LOGIN_SUCCESS: users.last_login_at deve ser atualizado');
const firstLastLoginAt = String(adminARowAfterA1.lastLoginAt);
console.log(`  [PASS] A1_LOGIN_SUCCESS: HTTP 200, 1 log SUCCESS, last_login_at=${firstLastLoginAt}`);

// A2_INVALID_PASSWORD
const wrongPwdRes = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'user-agent': 'PH375-Audit-Agent/1.0',
    'x-forwarded-for': '203.0.113.43',
  },
  body: JSON.stringify({ email: ADMIN_A_EMAIL, password: PASSWORD_WRONG }),
});
assert.equal(wrongPwdRes.status, 401, 'A2_INVALID_PASSWORD: senha errada deve responder 401');

const logsAfterA2 = await db.select().from(authAccessLogs);
assert.equal(logsAfterA2.length, 2, 'A2_INVALID_PASSWORD: deve gravar +1 linha em auth_access_logs');
const invalidLog = logsAfterA2.find((l) => l.resultado === 'INVALID_CREDENTIALS');
assert.ok(invalidLog, 'A2_INVALID_PASSWORD: resultado INVALID_CREDENTIALS deve estar gravado');
assert.equal(invalidLog.companyId, COMPANY_A, 'A2_INVALID_PASSWORD: company_id associado ao usuario');
assert.equal(invalidLog.userId, ADMIN_A_ID, 'A2_INVALID_PASSWORD: user_id associado ao usuario');
const serializedLogs = JSON.stringify(logsAfterA2);
assert.ok(!serializedLogs.includes(PASSWORD_WRONG), 'A2_INVALID_PASSWORD: senha errada nunca pode ser gravada');
assert.ok(!serializedLogs.includes(PASSWORD_VALID), 'A2_INVALID_PASSWORD: senha valida nunca pode ser gravada');
assert.ok(!serializedLogs.includes('scrypt$'), 'A2_INVALID_PASSWORD: hash de senha nunca pode ser gravado');

const [adminARowAfterA2] = await db.select().from(users).where(eq(users.id, ADMIN_A_ID));
assert.equal(String(adminARowAfterA2.lastLoginAt), firstLastLoginAt, 'A2_INVALID_PASSWORD: last_login_at deve permanecer INTACTO');
console.log('  [PASS] A2_INVALID_PASSWORD: HTTP 401, INVALID_CREDENTIALS gravado, last_login_at intacto, zero segredo');

// A3_INACTIVE_USER
const inactiveRes = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: INACTIVE_A_EMAIL, password: PASSWORD_VALID }),
});
assert.equal(inactiveRes.status, 401, 'A3_INACTIVE_USER: usuario inativo deve responder 401 generico');
const inactiveBody = await inactiveRes.json() as Record<string, unknown>;
assert.equal(inactiveBody.error, 'E-mail ou senha incorretos.', 'A3_INACTIVE_USER: resposta nao deve vazar que usuario esta inativo');
const logsAfterA3 = await db.select().from(authAccessLogs);
assert.ok(
  logsAfterA3.some((l) => l.resultado === 'INACTIVE_USER' && l.userId === INACTIVE_A_ID),
  'A3_INACTIVE_USER: deve gravar resultado INACTIVE_USER para o usuario inativo'
);
const [inactiveRow] = await db.select().from(users).where(eq(users.id, INACTIVE_A_ID));
assert.equal(inactiveRow.lastLoginAt, null, 'A3_INACTIVE_USER: usuario inativo nao deve ter last_login_at');
console.log('  [PASS] A3_INACTIVE_USER: HTTP 401 generico, INACTIVE_USER gravado, last_login_at NULL');

// A4_UNKNOWN_COMPANY
const unknownCompRes = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    email: ADMIN_A_EMAIL,
    password: PASSWORD_VALID,
    companyDocument: '99999999000199',
  }),
});
assert.equal(unknownCompRes.status, 401, 'A4_UNKNOWN_COMPANY: empresa desconhecida deve responder 401');
const logsAfterA4 = await db.select().from(authAccessLogs);
assert.ok(
  logsAfterA4.some((l) => l.resultado === 'UNKNOWN_COMPANY' && l.companyId === null && l.emailTentado === ADMIN_A_EMAIL),
  'A4_UNKNOWN_COMPANY: deve gravar UNKNOWN_COMPANY com company_id NULL'
);
console.log('  [PASS] A4_UNKNOWN_COMPANY: HTTP 401, UNKNOWN_COMPANY gravado com company_id NULL');

// A5_LOGOUT_AUDITED
const logoutRes = await fetch(`${BASE}/api/auth/logout`, {
  method: 'POST',
  headers: {
    cookie: adminACookie,
    'user-agent': 'PH375-Audit-Agent/1.0',
    'x-forwarded-for': '203.0.113.42',
  },
});
assert.equal(logoutRes.status, 204, 'A5_LOGOUT_AUDITED: logout deve responder 204');
const logsAfterA5 = await db.select().from(authAccessLogs);
const logoutRow = logsAfterA5.find((l) => l.resultado === 'LOGOUT');
assert.ok(logoutRow, 'A5_LOGOUT_AUDITED: deve gravar linha LOGOUT');
assert.equal(logoutRow.companyId, COMPANY_A, 'A5_LOGOUT_AUDITED: company_id deve ser extraido da sessao');
assert.equal(logoutRow.userId, ADMIN_A_ID, 'A5_LOGOUT_AUDITED: user_id deve ser extraido da sessao');
assert.equal(logoutRow.emailTentado, ADMIN_A_EMAIL, 'A5_LOGOUT_AUDITED: email do usuario deve ser preenchido no logout');
const [adminARowAfterA5] = await db.select().from(users).where(eq(users.id, ADMIN_A_ID));
assert.equal(String(adminARowAfterA5.lastLoginAt), firstLastLoginAt, 'A5_LOGOUT_AUDITED: logout nao altera last_login_at');
console.log('  [PASS] A5_LOGOUT_AUDITED: HTTP 204, LOGOUT gravado com user_id/company_id/email, last_login_at intacto');

// A6_SECOND_LOGIN_PRESERVES_HISTORY
await new Promise((resolve) => setTimeout(resolve, 25));
const loginOkRes2 = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: ADMIN_A_EMAIL, password: PASSWORD_VALID }),
});
assert.equal(loginOkRes2.status, 200, 'A6_SECOND_LOGIN_PRESERVES_HISTORY: segundo login deve responder 200');
const adminACookie2 = extractCookiePair(loginOkRes2);
const successRows = (await db.select().from(authAccessLogs)).filter(
  (l) => l.resultado === 'SUCCESS' && l.userId === ADMIN_A_ID
);
assert.equal(successRows.length, 2, 'A6_SECOND_LOGIN_PRESERVES_HISTORY: dois logins devem gerar exatamente 2 linhas SUCCESS distintas');
assert.notEqual(successRows[0].id, successRows[1].id, 'A6_SECOND_LOGIN_PRESERVES_HISTORY: ids devem ser unicos');
const [adminARowAfterA6] = await db.select().from(users).where(eq(users.id, ADMIN_A_ID));
assert.ok(
  new Date(String(adminARowAfterA6.lastLoginAt)).getTime() >= new Date(firstLastLoginAt).getTime(),
  'A6_SECOND_LOGIN_PRESERVES_HISTORY: last_login_at deve avancar no segundo login'
);
console.log('  [PASS] A6_SECOND_LOGIN_PRESERVES_HISTORY: 2 logins = 2 linhas SUCCESS preservadas, last_login_at atualizado');

// A7_ADMIN_API_AND_TENANT_ISOLATION
// Login do Admin B e do Operador A para testar isolamento e 403
const loginBRes = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: ADMIN_B_EMAIL, password: PASSWORD_VALID }),
});
assert.equal(loginBRes.status, 200, 'A7: login Admin B deve responder 200');

const loginOpRes = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: OP_A_EMAIL, password: PASSWORD_VALID }),
});
assert.equal(loginOpRes.status, 200, 'A7: login Operador A deve responder 200');
const opACookie = extractCookiePair(loginOpRes);

// GET /api/admin/users como Admin A
const adminUsersRes = await fetch(`${BASE}/api/admin/users`, {
  headers: { cookie: adminACookie2 },
});
assert.equal(adminUsersRes.status, 200, 'A7_ADMIN_API_AND_TENANT_ISOLATION: GET /api/admin/users deve responder 200');
const adminUsersBody = await adminUsersRes.json() as { items: Array<Record<string, unknown>> };
const adminADto = adminUsersBody.items.find((u) => u.id === ADMIN_A_ID);
const inactiveDto = adminUsersBody.items.find((u) => u.id === INACTIVE_A_ID);
assert.ok(typeof adminADto?.lastLoginAt === 'string' && adminADto.lastLoginAt.length > 0, 'A7: Admin A deve exibir lastLoginAt preenchido');
assert.equal(inactiveDto?.lastLoginAt, null, 'A7: usuario sem login deve exibir lastLoginAt=null');

// GET /api/admin/access-logs como Admin A (somente logs da Empresa A)
const accessLogsRes = await fetch(`${BASE}/api/admin/access-logs?limit=50`, {
  headers: { cookie: adminACookie2 },
});
assert.equal(accessLogsRes.status, 200, 'A7: GET /api/admin/access-logs para ADMIN deve responder 200');
const accessLogsBody = await accessLogsRes.json() as { items: Array<Record<string, unknown>> };
assert.ok(accessLogsBody.items.length >= 5, 'A7: Admin A deve ver os eventos da empresa A');
assert.ok(
  !accessLogsBody.items.some((item) => item.emailAttempted === ADMIN_B_EMAIL),
  'A7: logs da empresa B NAO podem vazar para Admin A'
);
assert.ok(
  !accessLogsBody.items.some((item) => item.outcome === 'UNKNOWN_COMPANY'),
  'A7: logs com company_id NULL NAO podem aparecer no painel da empresa A'
);

// GET /api/admin/access-logs como OPERATIONAL -> 403
const opLogsRes = await fetch(`${BASE}/api/admin/access-logs`, {
  headers: { cookie: opACookie },
});
assert.equal(opLogsRes.status, 403, 'A7: OPERATIONAL sem MANAGE_USERS deve receber 403 em /api/admin/access-logs');

// GET /api/admin/access-logs anonimo -> 401
const anonLogsRes = await fetch(`${BASE}/api/admin/access-logs`);
assert.equal(anonLogsRes.status, 401, 'A7: requisicao sem sessao deve receber 401 em /api/admin/access-logs');
console.log('  [PASS] A7_ADMIN_API_AND_TENANT_ISOLATION: lastLoginAt exposto, isolamento multi-tenant, 403 OPERATIONAL e 401 anonimo');

// A8_BLAST_RADIUS_ZERO
const brokenDb = {
  insert: () => ({
    values: async () => {
      throw new Error('SIMULATED_DB_OUTAGE_INSERT');
    },
  }),
  update: () => ({
    set: () => ({
      where: async () => {
        throw new Error('SIMULATED_DB_OUTAGE_UPDATE');
      },
    }),
  }),
} as unknown as typeof db;

const blastResult = await recordAuthAccessEvent(
  {
    resultado: 'SUCCESS',
    companyId: COMPANY_A,
    userId: ADMIN_A_ID,
    emailTentado: ADMIN_A_EMAIL,
  },
  brokenDb
);
assert.deepEqual(
  blastResult,
  { recorded: false, lastLoginUpdated: false },
  'A8_BLAST_RADIUS_ZERO: falha ao auditar nunca deve lancar excecao'
);
console.log('  [PASS] A8_BLAST_RADIUS_ZERO: falha de banco absorvida sem quebrar login');

// A9_LGPD_180D_RETENTION_PURGE
assert.equal(AUTH_ACCESS_LOG_RETENTION_DAYS, 180, 'A9_LGPD_180D_RETENTION_PURGE: retencao padrao deve ser 180 dias');
const oldTimestamp = new Date(Date.now() - 181 * 24 * 60 * 60 * 1000).toISOString();
await db.insert(authAccessLogs).values({
  id: 'ph375-old-lgpd-row',
  companyId: COMPANY_A,
  userId: ADMIN_A_ID,
  emailTentado: ADMIN_A_EMAIL,
  resultado: 'SUCCESS',
  ipAddress: '198.51.100.1',
  userAgent: 'LegacyAgent/1.0',
  correlationId: 'corr-old-181d',
  timestamp: oldTimestamp,
});
const purgedCount = await purgeExpiredAuthAccessLogs(180);
assert.equal(purgedCount, 1, 'A9_LGPD_180D_RETENTION_PURGE: deve expurgar exatamente o registro com > 180 dias');
const remainingAfterPurge = await db.select().from(authAccessLogs);
assert.ok(
  !remainingAfterPurge.some((l) => l.id === 'ph375-old-lgpd-row'),
  'A9_LGPD_180D_RETENTION_PURGE: registro antigo deve ter sido removido'
);
assert.ok(remainingAfterPurge.length >= 6, 'A9_LGPD_180D_RETENTION_PURGE: registros recentes devem permanecer intactos');
console.log('  [PASS] A9_LGPD_180D_RETENTION_PURGE: expurgo > 180 dias removeu 1 antigo e preservou recentes');

console.log(`PH-375 authAccessAuditHttpRunner: ALL 9 ASSERTIONS PASS (${aplicadas} migrations reais, PGlite descartavel)`);
process.exit(0);
