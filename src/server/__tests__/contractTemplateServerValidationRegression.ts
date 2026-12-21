import { readdirSync, readFileSync } from 'node:fs';
import express, { type NextFunction, type Request, type Response as ExpressResponse } from 'express';
import { createServer } from 'node:http';
import { sql } from 'drizzle-orm';
import { db } from '../../db';
import { registerContractRoutes } from '../contractRoutes';
import type { AuthenticatedPrincipal } from '../auth';
import { ContractStatus, RecurringFrequency } from '../../types/enums';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const companyWithTemplate = 'test-co-ph092-with-tpl';
const companyWithoutTemplate = 'test-co-ph092-no-tpl';
const adminWithTemplate = 'test-admin-ph092-with-tpl';
const adminWithoutTemplate = 'test-admin-ph092-no-tpl';
const driverWithTemplate = 'test-drv-ph092-with-tpl';
const vehicleWithTemplate = 'test-veh-ph092-with-tpl';
const driverWithoutTemplate = 'test-drv-ph092-no-tpl';
const vehicleWithoutTemplate = 'test-veh-ph092-no-tpl';
const activeTemplateId = 'test-tpl-ph092-active';

async function setupFixtures(): Promise<void> {
  const client = (db as any).$client;
  if (client && typeof client.exec === 'function') {
    for (const file of readdirSync('drizzle').filter((name) => name.endsWith('.sql')).sort()) {
      try {
        await client.exec(readFileSync(`drizzle/${file}`, 'utf8'));
      } catch {}
    }
  }

  await db.execute(sql`DELETE FROM audit_logs WHERE company_id IN (${companyWithTemplate}, ${companyWithoutTemplate})`);
  await db.execute(sql`DELETE FROM account_receivables WHERE company_id IN (${companyWithTemplate}, ${companyWithoutTemplate})`);
  await db.execute(sql`DELETE FROM contracts WHERE company_id IN (${companyWithTemplate}, ${companyWithoutTemplate})`);
  await db.execute(sql`DELETE FROM contract_templates WHERE company_id IN (${companyWithTemplate}, ${companyWithoutTemplate})`);

  await db.execute(sql`
    INSERT INTO companies (id, name, status, created_at, updated_at) VALUES
      (${companyWithTemplate}, 'PH092 With Template Co', 'ACTIVE', NOW(), NOW()),
      (${companyWithoutTemplate}, 'PH092 Without Template Co', 'ACTIVE', NOW(), NOW())
    ON CONFLICT (id) DO NOTHING
  `);

  await db.execute(sql`
    INSERT INTO users (id, company_id, name, email, role, active, created_at, updated_at) VALUES
      (${adminWithTemplate}, ${companyWithTemplate}, 'Admin With Tpl', 'admin-with-tpl@ph092.test', 'ADMIN', true, NOW(), NOW()),
      (${adminWithoutTemplate}, ${companyWithoutTemplate}, 'Admin No Tpl', 'admin-no-tpl@ph092.test', 'ADMIN', true, NOW(), NOW())
    ON CONFLICT (id) DO NOTHING
  `);

  await db.execute(sql`
    INSERT INTO vehicles (id, company_id, plate, renavam, status, created_at, updated_at) VALUES
      (${vehicleWithTemplate}, ${companyWithTemplate}, 'PH092A1', 'RENPH092A1', 'AVAILABLE', NOW(), NOW()),
      (${vehicleWithoutTemplate}, ${companyWithoutTemplate}, 'PH092B1', 'RENPH092B1', 'AVAILABLE', NOW(), NOW())
    ON CONFLICT (id) DO UPDATE SET status='AVAILABLE', current_driver_id='', current_contract_id='', updated_at=NOW()
  `);

  await db.execute(sql`
    INSERT INTO drivers (
      id, company_id, name, phone, cpf, cnh, active, cnh_expiration, status, app_platforms, is_archived, created_at, updated_at
    ) VALUES
      (${driverWithTemplate}, ${companyWithTemplate}, 'Motorista PH092 A', '11999000001', '52998224725', '12345678901', true, '2035-01-01', 'ACTIVE', ARRAY['Uber'], false, NOW(), NOW()),
      (${driverWithoutTemplate}, ${companyWithoutTemplate}, 'Motorista PH092 B', '11999000002', '12345678909', '12345678902', true, '2035-01-01', 'ACTIVE', ARRAY['Uber'], false, NOW(), NOW())
    ON CONFLICT (id) DO UPDATE SET status='ACTIVE', cnh_expiration='2035-01-01', updated_at=NOW()
  `);

  await db.execute(sql`
    INSERT INTO contract_templates (
      id, company_id, template_key, title, content_markdown, is_current, is_active, version_number, is_archived, created_by, created_at, updated_at
    ) VALUES
      (${activeTemplateId}, ${companyWithTemplate}, 'modelo-ph092', 'Modelo Padrao PH092', '# Contrato PH092', true, true, 1, false, ${adminWithTemplate}, NOW(), NOW())
    ON CONFLICT (id) DO UPDATE SET is_current=true, is_active=true, is_archived=false, updated_at=NOW()
  `);
}

async function run(): Promise<void> {
  await setupFixtures();

  const principals: Record<string, AuthenticatedPrincipal> = {
    withTemplate: {
      userId: adminWithTemplate,
      companyId: companyWithTemplate,
      name: 'Admin With Tpl',
      role: 'ADMIN',
      permissions: [],
    },
    withoutTemplate: {
      userId: adminWithoutTemplate,
      companyId: companyWithoutTemplate,
      name: 'Admin No Tpl',
      role: 'ADMIN',
      permissions: [],
    },
  };

  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: ExpressResponse, next: NextFunction) => {
    const tenantKey = String(req.headers['x-test-principal'] || 'withTemplate');
    (req as Request & { principal?: AuthenticatedPrincipal }).principal = principals[tenantKey];
    next();
  });
  registerContractRoutes(app);

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert(address && typeof address === 'object', 'Failed to bind test HTTP server');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const basePayload = {
      vehicleId: vehicleWithTemplate,
      driverId: driverWithTemplate,
      startDate: '2026-12-20',
      status: ContractStatus.DRAFT,
      rentalAmount: 650,
      billingPeriodicity: RecurringFrequency.WEEKLY,
      billingDueDayOfWeek: 1,
      securityDepositAmount: 1000,
      franchiseKm: 1500,
      excessKmRate: 0.6,
    };

    // 1. POST /api/contracts sem templateId quando empresa tem modelo ativo -> 400
    const missingRes = await fetch(`${baseUrl}/api/contracts`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-idempotency-key': 'ph092-missing-template',
        'x-test-principal': 'withTemplate',
      },
      body: JSON.stringify(basePayload),
    });
    const missingBody = await missingRes.json();
    assert(
      missingRes.status === 400,
      `POST_WITHOUT_TEMPLATE_MUST_RETURN_400: expected 400, got ${missingRes.status} (${JSON.stringify(missingBody)})`,
    );
    assert(
      String(missingBody?.error || '') === 'Invalid contract request',
      `POST_WITHOUT_TEMPLATE_ERROR_MESSAGE: unexpected error "${missingBody?.error}"`,
    );

    // 2. POST /api/contracts com templateId vazio/espacos/null -> 400
    for (const [label, value] of [['empty', ''], ['whitespace', '   '], ['null', null]] as const) {
      const blankRes = await fetch(`${baseUrl}/api/contracts`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-idempotency-key': `ph092-blank-${label}`,
          'x-test-principal': 'withTemplate',
        },
        body: JSON.stringify({ ...basePayload, templateId: value }),
      });
      const blankBody = await blankRes.json();
      assert(
        blankRes.status === 400,
        `POST_BLANK_TEMPLATE_${label.toUpperCase()}_MUST_RETURN_400: expected 400, got ${blankRes.status} (${JSON.stringify(blankBody)})`,
      );
    }

    // Confirmar 0 contratos persistidos para companyWithTemplate apos rejeicoes
    const countAfterReject = await db.execute(sql`SELECT count(*)::int AS count FROM contracts WHERE company_id=${companyWithTemplate}`);
    const rejectedCount = Number(((countAfterReject as any)?.rows?.[0])?.count ?? 0);
    assert(rejectedCount === 0, `NO_CONTRACT_PERSISTED_ON_REJECT: expected 0, got ${rejectedCount}`);

    // 3. POST /api/contracts com templateId valido -> 201
    const validRes = await fetch(`${baseUrl}/api/contracts`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-idempotency-key': 'ph092-valid-template',
        'x-test-principal': 'withTemplate',
      },
      body: JSON.stringify({ ...basePayload, templateId: activeTemplateId }),
    });
    const validBody = await validRes.json();
    assert(
      validRes.status === 201,
      `POST_WITH_VALID_TEMPLATE_MUST_RETURN_201: expected 201, got ${validRes.status} (${JSON.stringify(validBody)})`,
    );
    const createdId = String(validBody?.item?.id || '');
    assert(createdId && validBody?.item?.templateId === activeTemplateId, 'CREATED_CONTRACT_MUST_PERSIST_TEMPLATE_ID');

    // 4. PATCH /api/contracts/:id tentando limpar templateId -> 400
    for (const [label, value] of [['empty', ''], ['null', null]] as const) {
      const clearRes = await fetch(`${baseUrl}/api/contracts/${createdId}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-test-principal': 'withTemplate',
        },
        body: JSON.stringify({ templateId: value }),
      });
      const clearBody = await clearRes.json();
      assert(
        clearRes.status === 400,
        `PATCH_CLEAR_TEMPLATE_${label.toUpperCase()}_MUST_RETURN_400: expected 400, got ${clearRes.status} (${JSON.stringify(clearBody)})`,
      );
    }

    // 5. PATCH /api/contracts/:id sem templateId (editando notes) -> 200 e preserva templateId
    const patchNotesRes = await fetch(`${baseUrl}/api/contracts/${createdId}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-test-principal': 'withTemplate',
      },
      body: JSON.stringify({ notes: 'Observacao atualizada PH-092' }),
    });
    const patchNotesBody = await patchNotesRes.json();
    assert(
      patchNotesRes.status === 200 && patchNotesBody?.item?.templateId === activeTemplateId,
      `PATCH_OTHER_FIELDS_MUST_PRESERVE_TEMPLATE_ID: status=${patchNotesRes.status}`,
    );

    // 6. Empresa SEM templates ativos: POST /api/contracts sem templateId -> 201
    const noTplRes = await fetch(`${baseUrl}/api/contracts`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-idempotency-key': 'ph092-company-without-template',
        'x-test-principal': 'withoutTemplate',
      },
      body: JSON.stringify({
        ...basePayload,
        vehicleId: vehicleWithoutTemplate,
        driverId: driverWithoutTemplate,
      }),
    });
    const noTplBody = await noTplRes.json();
    assert(
      noTplRes.status === 201,
      `POST_COMPANY_WITHOUT_TEMPLATES_MUST_RETURN_201: expected 201, got ${noTplRes.status} (${JSON.stringify(noTplBody)})`,
    );

    console.log('PH-092_CONTRACT_TEMPLATE_SERVER_VALIDATION_PASS');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('PH-092_CONTRACT_TEMPLATE_SERVER_VALIDATION_FAIL:', error);
    process.exit(1);
  });
