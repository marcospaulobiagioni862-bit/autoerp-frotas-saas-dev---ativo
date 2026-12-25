import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import express from 'express';
import { sql } from 'drizzle-orm';
import { db } from '../../db';
import { registerVehicleRoutes } from '../vehicleRoutes';
import { registerMaintenancePreventiveRoutes } from '../maintenancePreventiveRoutes';
import { MaintenancePreventiveAuthority } from '../maintenancePreventiveAuthority';
import { materializeMaintenanceAlerts } from '../maintenancePreventiveAlerts';
import type { AuthenticatedPrincipal } from '../auth';

const COMPANY_ID = 'autoerp-20-company';
const USER_ID = 'autoerp-20-admin';
const PRINCIPAL: AuthenticatedPrincipal = {
  companyId: COMPANY_ID,
  userId: USER_ID,
  name: 'AUTOERP-20 Admin',
  role: 'ADMIN',
  permissions: ['*'],
};

async function jsonFetch(url: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  const response = await fetch(url, init);
  const text = await response.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

async function main(): Promise<void> {
  const pgliteClient = (db as any).$client;
  if (pgliteClient && typeof pgliteClient.exec === 'function') {
    for (const file of readdirSync('drizzle').filter((name) => name.endsWith('.sql')).sort()) {
      try {
        await pgliteClient.exec(readFileSync(`drizzle/${file}`, 'utf8'));
      } catch {
        // Migration ja aplicada no PGlite ou sintaxe especifica de PG completo
      }
    }
  }

  await db.execute(sql`DELETE FROM notifications WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM audit_logs WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM maintenance_rule_configs WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM maintenance_plans WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM vehicle_km_records WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM vehicle_ownership_history WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM vehicles WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM users WHERE company_id = ${COMPANY_ID}`);
  await db.execute(sql`DELETE FROM companies WHERE id = ${COMPANY_ID}`);

  await db.execute(sql`INSERT INTO companies (id, name, status, created_at, updated_at) VALUES (${COMPANY_ID}, 'AUTOERP-20 Frota Mista', 'ACTIVE', NOW(), NOW())`);
  await db.execute(sql`INSERT INTO users (id, company_id, name, email, role, active, permissions, created_at, updated_at) VALUES (${USER_ID}, ${COMPANY_ID}, 'AUTOERP-20 Admin', 'autoerp20@test.local', 'ADMIN', true, ARRAY['*'], NOW(), NOW())`);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).principal = PRINCIPAL;
    next();
  });
  registerVehicleRoutes(app);
  registerMaintenancePreventiveRoutes(app);

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('HTTP test server address unavailable');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const vehiclePayload = (plate: string, brand: string, model: string, renavam: string, chassis: string, category: string, vehicleType?: string) => ({
      plate,
      brand,
      model,
      yearFabrication: 2025,
      yearModel: 2026,
      color: 'Prata',
      renavam,
      chassis,
      currentKm: 0,
      nextMaintenanceKm: 1000,
      fuelType: 'Flex',
      category,
      ...(vehicleType !== undefined ? { vehicleType } : {}),
      acquisitionValue: 30000,
      currentValue: 28000,
      rentalValueBase: 600,
      ownerType: 'COMPANY',
    });

    const invalidTypeRes = await jsonFetch(`${baseUrl}/api/fleet/vehicles`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(vehiclePayload('INV2A00', 'Brand', 'Model', 'REN20INV0', 'CHS20INV0', 'SUV', 'AVIAO')),
    });
    assert.equal(invalidTypeRes.status, 400, 'vehicleType invalido deve retornar 400');

    const carroRes = await jsonFetch(`${baseUrl}/api/fleet/vehicles`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(vehiclePayload('CAR2A01', 'Fiat', 'Argo', 'REN20CAR1', 'CHS20CAR1', 'Hatch / Sedan Compacto', 'CARRO')),
    });
    assert.equal(carroRes.status, 201, `cadastro de carro falhou: ${JSON.stringify(carroRes.body)}`);
    assert.equal(carroRes.body.item.vehicleType, 'CARRO');
    const carroId = String(carroRes.body.item.id);

    const motoRes = await jsonFetch(`${baseUrl}/api/fleet/vehicles`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(vehiclePayload('MOT2B02', 'Honda', 'CG 160 Fan', 'REN20MOT2', 'CHS20MOT2', 'Moto / Motocicleta', 'MOTO')),
    });
    assert.equal(motoRes.status, 201, `cadastro de moto falhou: ${JSON.stringify(motoRes.body)}`);
    assert.equal(motoRes.body.item.vehicleType, 'MOTO');
    const motoId = String(motoRes.body.item.id);

    // Criar planos preventivos de 1000 km para ambos
    const planCarroRes = await jsonFetch(`${baseUrl}/api/maintenance/plans`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ vehicleId: carroId, name: 'Revisão 1000 km Carro', maintenanceType: 'OIL_FILTER', intervalKm: 1000, priority: 'MEDIUM' }),
    });
    assert.equal(planCarroRes.status, 201);
    const planCarroId = String(planCarroRes.body.item.id);

    const planMotoRes = await jsonFetch(`${baseUrl}/api/maintenance/plans`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ vehicleId: motoId, name: 'Revisão 1000 km Moto', maintenanceType: 'OIL_FILTER', intervalKm: 1000, priority: 'MEDIUM' }),
    });
    assert.equal(planMotoRes.status, 201);
    const planMotoId = String(planMotoRes.body.item.id);

    // Regras configuradas explicitamente: GLOBAL = 1000/500 km, MOTO = 150/50 km
    const putGlobalRes = await jsonFetch(`${baseUrl}/api/maintenance/rules/GLOBAL`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ warningKm: 1000, urgentKm: 500, warningDays: 15, urgentDays: 7, toleranceKm: 0, toleranceDays: 0, active: true }),
    });
    assert.equal(putGlobalRes.status, 200);
    assert.equal(putGlobalRes.body.item.scopeType, 'GLOBAL');

    const putMotoRes = await jsonFetch(`${baseUrl}/api/maintenance/rules/CATEGORY/MOTO`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ warningKm: 150, urgentKm: 50, warningDays: 15, urgentDays: 7, toleranceKm: 0, toleranceDays: 0, active: true }),
    });
    assert.equal(putMotoRes.status, 200);
    assert.equal(putMotoRes.body.item.scopeType, 'CATEGORY');
    assert.equal(putMotoRes.body.item.scopeKey, 'MOTO');
    assert.equal(putMotoRes.body.item.warningKm, 150);

    // Escopos rejeitados no contrato atual (MODEL / MAINTENANCE_TYPE / VEHICLE) falham fechado com 400
    for (const unsupported of ['MODEL', 'MAINTENANCE_TYPE', 'VEHICLE']) {
      const badScopeRes = await jsonFetch(`${baseUrl}/api/maintenance/rules/${unsupported}/ANY`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ warningKm: 300, urgentKm: 100, warningDays: 10, urgentDays: 5, toleranceKm: 0, toleranceDays: 0, active: true }),
      });
      assert.equal(badScopeRes.status, 400, `Escopo nao suportado ${unsupported} deve retornar 400`);
    }

    const listRulesRes = await jsonFetch(`${baseUrl}/api/maintenance/rules`);
    assert.equal(listRulesRes.status, 200);
    assert.ok(listRulesRes.body.items.some((r: any) => r.scopeType === 'CATEGORY' && r.scopeKey === 'MOTO'), 'listRules deve conter regra MOTO');

    // Avancar ambos os veiculos para 800 km (faltam 200 km para 1000 km)
    await db.execute(sql`UPDATE vehicles SET current_km = 800, updated_at = NOW() WHERE company_id = ${COMPANY_ID} AND id IN (${carroId}, ${motoId})`);

    const plansRes = await jsonFetch(`${baseUrl}/api/maintenance/plans`);
    assert.equal(plansRes.status, 200);
    const items = plansRes.body.items as any[];
    const projectedCarro = items.find((item) => item.id === planCarroId);
    const projectedMoto = items.find((item) => item.id === planMotoId);
    assert.ok(projectedCarro && projectedMoto, 'planos de carro e moto devem ser retornados');

    // CARRO herda regra GLOBAL (aviso 1000 km): faltam 200 km <= 500 km? URGENT/UPCOMING (KM500 / UPCOMING)
    assert.equal(projectedCarro.projectedStatus, 'UPCOMING', 'CARRO em 800 km deve entrar em UPCOMING pela regra global (1000/500 km)');
    assert.equal(projectedCarro.projectedStage, 'KM500', 'CARRO em 800 km deve estar em KM500');

    // MOTO usa regra MOTO (aviso 150 km): faltam 200 km > 150 km => em dia (OK / NONE)
    assert.equal(projectedMoto.projectedStatus, 'OK', 'MOTO em 800 km deve permanecer OK com regra MOTO (aviso 150 km)');
    assert.equal(projectedMoto.projectedStage, 'NONE', 'MOTO em 800 km deve ficar em estagio NONE com regra MOTO');

    // Materializacao de alertas gera notificacao para CARRO, mas nao para MOTO
    const today = new Date().toISOString().slice(0, 10);
    const insertedAlerts = await materializeMaintenanceAlerts(COMPANY_ID, today);
    assert.equal(insertedAlerts, 1, 'Somente o CARRO deve gerar notificacao preventiva aos 800 km');

    const singleMoto = await MaintenancePreventiveAuthority.getPlan(COMPANY_ID, planMotoId);
    assert.equal(singleMoto?.projectedStatus, 'OK', 'getPlan da MOTO deve respeitar regra CATEGORY/MOTO');

    // Desativar regra MOTO restaura heranca da regra GLOBAL
    const disableMotoRes = await jsonFetch(`${baseUrl}/api/maintenance/rules/CATEGORY/MOTO`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ warningKm: 150, urgentKm: 50, warningDays: 15, urgentDays: 7, toleranceKm: 0, toleranceDays: 0, active: false }),
    });
    assert.equal(disableMotoRes.status, 200);
    const fallbackMoto = await MaintenancePreventiveAuthority.getPlan(COMPANY_ID, planMotoId);
    assert.equal(fallbackMoto?.projectedStatus, 'UPCOMING', 'MOTO sem regra ativa deve voltar a herdar regra GLOBAL');

    console.log('AUTOERP-20 maintenance category/vehicleType rule regression: PASS');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
