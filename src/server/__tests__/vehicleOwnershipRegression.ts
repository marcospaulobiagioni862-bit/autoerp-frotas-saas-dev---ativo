import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import express, { type Request, type Response as ExpressResponse, type NextFunction } from 'express';
import { sql } from 'drizzle-orm';
import type { Vehicle, VehicleOwnershipHistory } from '../../types/entities';
import type { AuthenticatedPrincipal } from '../auth';

// Garante PGlite descartável quando executado localmente sem DATABASE_URL (ex: npm run test:vehicle-ownership)
if (!process.env.DATABASE_URL?.trim() && process.env.NODE_ENV !== 'production') {
  process.env.ALLOW_EPHEMERAL_PGLITE = 'true';
}

const { db } = await import('../../db/index.js');
const { registerVehicleRoutes } = await import('../vehicleRoutes.js');

const COMPANY_ID = 'company-test-ownership';
const USER_ID = 'user-001';

async function ensureSchemaAndFixtures(): Promise<void> {
  const regCheck = (await db.execute(sql`SELECT to_regclass('vehicle_ownership_history') AS tbl`)) as {
    rows?: Array<{ tbl?: string | null }>;
  } & Array<{ tbl?: string | null }>;
  const hasTable = Boolean(regCheck.rows?.[0]?.tbl || regCheck[0]?.tbl);

  if (!hasTable) {
    const client = (db as unknown as { $client?: { exec?: (sqlText: string) => Promise<unknown> } }).$client;
    if (!client || typeof client.exec !== 'function') {
      throw new Error(
        'Tabela "vehicle_ownership_history" não encontrada e conexão não é PGlite. Execute migrate_test_db.cjs antes.',
      );
    }

    let applied = 0;
    let applied0087 = false;
    for (const file of readdirSync('drizzle').filter((name) => name.endsWith('.sql')).sort()) {
      try {
        await client.exec(readFileSync(`drizzle/${file}`, 'utf8'));
        applied += 1;
        if (file.startsWith('0087_')) applied0087 = true;
      } catch (err) {
        if (file.startsWith('0087_')) {
          throw new Error(`Migration 0087 falhou no PGlite: ${err instanceof Error ? err.message : String(err)}`, {
            cause: err,
          });
        }
      }
    }

    assert.ok(applied >= 50, `Apenas ${applied} migrations aplicadas; schema insuficiente`);
    assert.equal(applied0087, true, 'Migration 0087_vehicle_ownership.sql deve ser aplicada no PGlite');
  }

  await cleanupFixtures();

  await db.execute(sql`
    INSERT INTO companies (id, name, document, status, created_at, updated_at)
    VALUES (${COMPANY_ID}, 'Locadora Teste Titularidade', '22791551000153', 'ACTIVE', NOW(), NOW())
    ON CONFLICT (id) DO NOTHING
  `);

  await db.execute(sql`
    INSERT INTO users (id, company_id, name, email, role, active, permissions, created_at, updated_at)
    VALUES (${USER_ID}, ${COMPANY_ID}, 'Operador Frotas', 'ownership-test@autoerp.local', 'ADMIN', true, ARRAY['*'], NOW(), NOW())
    ON CONFLICT (id) DO NOTHING
  `);
}

async function cleanupFixtures(): Promise<void> {
  // audit_logs é append-only por trigger; nunca executar DELETE em audit_logs.
  await db.execute(sql`DELETE FROM vehicle_ownership_history WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM vehicle_km_records WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM maintenance_plans WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM maintenance_plan_templates WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM vehicles WHERE company_id = ${COMPANY_ID}`);
}

async function runVehicleOwnershipSuite(): Promise<void> {
  await ensureSchemaAndFixtures();

  const app = express();
  app.use(express.json());

  const currentPrincipal: AuthenticatedPrincipal = {
    userId: USER_ID,
    companyId: COMPANY_ID,
    name: 'Operador Frotas',
    role: 'ADMIN',
    permissions: ['*'],
  };

  app.use((req: Request, _res: ExpressResponse, next: NextFunction) => {
    (req as Request & { principal?: AuthenticatedPrincipal }).principal = { ...currentPrincipal };
    next();
  });

  registerVehicleRoutes(app);

  const server: Server = app.listen(0);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 3000;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    console.log('1. Validando criação de veículo próprio (TRIFLEX) contra PostgresVehicleRepository real');
    const resCompany = await fetch(`${baseUrl}/api/fleet/vehicles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plate: 'ERE9I71',
        renavam: '12345678901',
        chassis: '9BWAG45U6PT063001',
        brand: 'VW',
        model: 'Gol',
        color: 'Branco',
        fuelType: 'Flex',
        currentKm: 15000,
        acquisitionValue: 50000,
        currentValue: 48000,
        rentalValueBase: 1800,
        yearFabrication: 2023,
        yearModel: 2024,
        category: 'Hatch / Sedan Compacto',
        ownerType: 'COMPANY',
        ownerName: 'TRIFLEX ASSISTENCIA TECNICA DE MAQUINAS',
        ownerDocument: '22.791.551/0001-53',
        crlvExerciseYear: 2026,
        registrationState: 'SP',
        registrationCity: 'Sorocaba',
      }),
    });

    assert.equal(resCompany.status, 201, `Expected 201, got ${resCompany.status}`);
    const dataCompany = (await resCompany.json()) as { item: Vehicle };
    const createdCompany = dataCompany.item;
    assert.equal(createdCompany.ownerType, 'COMPANY');
    assert.equal(createdCompany.possessionType, 'PROPRIO');
    assert.equal(createdCompany.sneCoverageStatus, 'COBERTO_CNPJ');
    assert.equal(createdCompany.crlvExerciseYear, 2026);
    assert.equal(createdCompany.registrationState, 'SP');

    console.log('2. Validando histórico temporal inicial do veículo cadastrado');
    const histCompanyRes = await fetch(`${baseUrl}/api/fleet/vehicles/${createdCompany.id}/ownership-history`);
    assert.equal(histCompanyRes.status, 200);
    const histData = (await histCompanyRes.json()) as { items: VehicleOwnershipHistory[] };
    assert.equal(histData.items.length, 1);
    assert.equal(histData.items[0].reason, 'CADASTRO_INICIAL');
    assert.equal(histData.items[0].ownerType, 'COMPANY');

    console.log('3. Validando criação de veículo em leasing/banco no CRLV (Bradesco)');
    const resLeasing = await fetch(`${baseUrl}/api/fleet/vehicles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plate: 'EJJ2B56',
        renavam: '13194010121',
        chassis: '9BWAG45U6PT063086',
        brand: 'VW',
        model: 'Gol MPI',
        color: 'Prata',
        fuelType: 'Flex',
        currentKm: 25000,
        acquisitionValue: 60000,
        currentValue: 55000,
        rentalValueBase: 2000,
        yearFabrication: 2022,
        yearModel: 2023,
        category: 'Hatch / Sedan Compacto',
        ownerType: 'FINANCED_LEASING',
        ownerName: 'BANCO BRADESCO FINANCIAMENTOS SA',
        ownerDocument: '07.207.996/0001-50',
        financialRestriction: 'ARRENDAMENTO_MERCANTIL',
        financialInstitution: 'Banco Bradesco Financiamentos S.A.',
        crlvExerciseYear: 2026,
      }),
    });

    assert.equal(resLeasing.status, 201);
    const dataLeasing = (await resLeasing.json()) as { item: Vehicle };
    const createdLeasing = dataLeasing.item;
    assert.equal(createdLeasing.ownerType, 'FINANCED_LEASING');
    assert.equal(createdLeasing.financialRestriction, 'ARRENDAMENTO_MERCANTIL');
    assert.equal(createdLeasing.sneCoverageStatus, 'DESCOBERTO_BANCO_LEASING');

    console.log('4. Validando criação de veículo de sócio (Marcos)');
    const resPartner = await fetch(`${baseUrl}/api/fleet/vehicles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plate: 'TIO3C61',
        renavam: '11122233344',
        chassis: '9C6RG7720S0019999',
        brand: 'Triumph',
        model: 'Tiger 1200',
        color: 'Preto',
        fuelType: 'Gasolina',
        currentKm: 8000,
        acquisitionValue: 80000,
        currentValue: 75000,
        rentalValueBase: 3500,
        yearFabrication: 2023,
        yearModel: 2023,
        category: 'Moto / Motocicleta',
        ownerType: 'PARTNER',
        ownerName: 'MARCOS PAULO BIAGIONI ROCHA',
      }),
    });
    assert.equal(resPartner.status, 201);
    const dataPartner = (await resPartner.json()) as { item: Vehicle };
    assert.equal(dataPartner.item.ownerType, 'PARTNER');
    assert.equal(dataPartner.item.sneCoverageStatus, 'PENDENTE_CPF_TITULAR');

    console.log('5. Validando rejeição fail-closed de CPF inválido');
    const resBadCpf = await fetch(`${baseUrl}/api/fleet/vehicles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plate: 'BAD1A11',
        renavam: '99988877766',
        chassis: '9BWAG45U6PT063099',
        brand: 'Fiat',
        model: 'Uno',
        color: 'Branco',
        fuelType: 'Flex',
        currentKm: 10000,
        acquisitionValue: 30000,
        currentValue: 28000,
        rentalValueBase: 1200,
        yearFabrication: 2020,
        yearModel: 2020,
        category: 'Hatch / Sedan Compacto',
        ownerDocument: '111.111.111-11',
      }),
    });
    assert.equal(resBadCpf.status, 400);
    const badData = (await resBadCpf.json()) as { error: string };
    assert.ok(badData.error.includes('CPF do proprietário inválido'));

    console.log('6. Validando transição de titularidade temporal real no Postgres (Caso UFI3B85: Bradesco -> Triflex)');
    const resMoto = await fetch(`${baseUrl}/api/fleet/vehicles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plate: 'UFI3B85',
        renavam: '01492585286',
        chassis: '9C6RG7720S0019929',
        brand: 'YAMAHA',
        model: 'FZ15 FAZER ABS',
        color: 'Cinza',
        fuelType: 'Flex',
        currentKm: 5000,
        acquisitionValue: 18000,
        currentValue: 17500,
        rentalValueBase: 1000,
        yearFabrication: 2025,
        yearModel: 2025,
        category: 'Moto / Motocicleta',
        ownerType: 'FINANCED_LEASING',
        ownerName: 'BANCO BRADESCO FINANCIAMENTOS SA',
        financialRestriction: 'ARRENDAMENTO_MERCANTIL',
      }),
    });
    assert.equal(resMoto.status, 201);
    const motoData = (await resMoto.json()) as { item: Vehicle };
    const motoId = motoData.item.id;

    // Garante separação temporal estrita em effective_from entre cadastro inicial e quitação
    await new Promise((resolve) => setTimeout(resolve, 15));

    const resQuita = await fetch(`${baseUrl}/api/fleet/vehicles/${motoId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerType: 'COMPANY',
        ownerName: 'TRIFLEX ASSISTENCIA TECNICA DE MAQUINAS',
        ownerDocument: '22791551000153',
        financialRestriction: 'NONE',
        ownershipChangeReason: 'QUITACAO_FINANCIAMENTO',
      }),
    });
    assert.equal(resQuita.status, 200);
    const quitaData = (await resQuita.json()) as { item: Vehicle };
    assert.equal(quitaData.item.ownerType, 'COMPANY');
    assert.equal(quitaData.item.sneCoverageStatus, 'COBERTO_CNPJ');

    const histMotoRes = await fetch(`${baseUrl}/api/fleet/vehicles/${motoId}/ownership-history`);
    assert.equal(histMotoRes.status, 200);
    const histMotoData = (await histMotoRes.json()) as { items: VehicleOwnershipHistory[] };
    const items = histMotoData.items;
    assert.equal(items.length, 2, 'Deve ter 2 registros históricos');

    assert.equal(items[0].ownerType, 'COMPANY');
    assert.equal(items[0].reason, 'QUITACAO_FINANCIAMENTO');
    assert.equal(items[0].effectiveTo, undefined);

    assert.equal(items[1].ownerType, 'FINANCED_LEASING');
    assert.equal(items[1].reason, 'CADASTRO_INICIAL');
    assert.ok(items[1].effectiveTo, 'Registro anterior deve ter data de término de vigência');

    console.log('7. Validando veículo com Alienação Fiduciária (Caso SHJ1E49: proprietário no CRLV é a empresa, banco no gravame)');
    const resFiduciary = await fetch(`${baseUrl}/api/fleet/vehicles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        plate: 'SHJ1E49',
        renavam: '01343167873',
        chassis: '9BHCU51AAPP423769',
        brand: 'HYUNDAI',
        model: 'HB20 10M COMFORT',
        color: 'Branca',
        fuelType: 'Flex',
        currentKm: 12000,
        acquisitionValue: 68000,
        currentValue: 64000,
        rentalValueBase: 2200,
        yearFabrication: 2023,
        yearModel: 2023,
        category: 'Hatch / Sedan Compacto',
        ownerType: 'COMPANY',
        ownerName: 'TRIFLEX ASSISTENCIA TECNICA DE MAQUINAS',
        ownerDocument: '22.791.551/0001-53',
        financialRestriction: 'ALIENACAO_FIDUCIARIA',
        financialInstitution: 'Banco Bradesco Financiamentos S.A.',
        crlvExerciseYear: 2026,
      }),
    });
    assert.equal(resFiduciary.status, 201);
    const fiduciaryData = (await resFiduciary.json()) as { item: Vehicle };
    assert.equal(fiduciaryData.item.ownerType, 'COMPANY');
    assert.equal(fiduciaryData.item.possessionType, 'PROPRIO');
    assert.equal(fiduciaryData.item.financialRestriction, 'ALIENACAO_FIDUCIARIA');
    assert.equal(fiduciaryData.item.sneCoverageStatus, 'COBERTO_CNPJ');

    console.log('Vehicle Ownership & SNE Coverage Regression Suite: ALL TESTS PASS');
  } finally {
    await cleanupFixtures().catch(() => {});
    server.close();
    server.closeAllConnections?.();
  }
  process.exit(0);
}

runVehicleOwnershipSuite().catch((err) => {
  console.error('REGRESSION SUITE FAILED:', err);
  process.exit(1);
});
