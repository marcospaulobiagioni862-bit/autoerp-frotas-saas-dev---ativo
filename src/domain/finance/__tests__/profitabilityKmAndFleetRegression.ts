/**
 * AUTOERP-58 — Rentabilidade real por KM, comparativo da frota e limpeza da DRE em Caixa.
 *
 * Exercita diretamente o codigo de producao:
 *   - computeKmTraveledInPeriod e ProfitabilityService (domain/finance/ProfitabilityService.ts)
 *   - DREStatement (components/finance/DREStatement.tsx via renderToStaticMarkup)
 *   - registerFinanceRoutes + UnitOfWork contra PGlite com todas as migrations reais (drizzle/*.sql)
 */
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { sql } from 'drizzle-orm';
import { db } from '../../../db';
import { registerFinanceRoutes } from '../../../server/financeRoutes';
import type { AuthenticatedPrincipal } from '../../../server/auth';
import { DREStatement } from '../../../components/finance/DREStatement';
import { VehicleProfitabilityBreakdown } from '../../../components/finance/VehicleProfitabilityBreakdown';
import { ProfitabilityService, computeKmTraveledInPeriod } from '../ProfitabilityService';
import type { ITransactionContext } from '../ITransactionContext';
import {
  AccountingRegime,
  ObligationStatus,
  OriginType,
  TransactionType,
  VehicleStatus,
} from '../../../types/enums';
import type { KmRecord } from '../../../types/entities';
import type { DREReport, VehicleProfitabilityReport } from '../../../types/reports';

function rows(result: unknown): Array<Record<string, unknown>> {
  const value = result as { rows?: unknown };
  return Array.isArray(value?.rows)
    ? (value.rows as Array<Record<string, unknown>>)
    : (Array.isArray(result) ? (result as Array<Record<string, unknown>>) : []);
}

function visibleText(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function testPureKmAndFleetDomain(): Promise<void> {
  const companyA = 'autoerp58-pure-a';
  const companyB = 'autoerp58-pure-b';
  const kmRecords: KmRecord[] = [
    { id: 'km-out-before', companyId: companyA, vehicleId: 'veh-1', kmValue: 40000, recordDate: '2026-07-30', readingType: 'PERIODIC', createdAt: '2026-07-30T10:00:00.000Z' },
    { id: 'km-in-1', companyId: companyA, vehicleId: 'veh-1', kmValue: 50000, recordDate: '2026-08-02', readingType: 'CHECK_OUT', createdAt: '2026-08-02T10:00:00.000Z' },
    { id: 'km-in-2', companyId: companyA, vehicleId: 'veh-1', kmValue: 51500, recordDate: '2026-08-12', readingType: 'PERIODIC', createdAt: '2026-08-12T10:00:00.000Z' },
    { id: 'km-in-3', companyId: companyA, vehicleId: 'veh-1', kmValue: 53500, recordDate: '2026-08-29', readingType: 'CHECK_IN', createdAt: '2026-08-29T10:00:00.000Z' },
    { id: 'km-out-after', companyId: companyA, vehicleId: 'veh-1', kmValue: 59000, recordDate: '2026-09-02', readingType: 'PERIODIC', createdAt: '2026-09-02T10:00:00.000Z' },
    { id: 'km-foreign', companyId: companyB, vehicleId: 'veh-1', kmValue: 99999, recordDate: '2026-08-30', readingType: 'PERIODIC', createdAt: '2026-08-30T10:00:00.000Z' },
    { id: 'km-single', companyId: companyA, vehicleId: 'veh-2', kmValue: 12000, recordDate: '2026-08-15', readingType: 'PERIODIC', createdAt: '2026-08-15T10:00:00.000Z' },
    { id: 'km-equal-1', companyId: companyA, vehicleId: 'veh-3', kmValue: 20000, recordDate: '2026-08-05', readingType: 'PERIODIC', createdAt: '2026-08-05T10:00:00.000Z' },
    { id: 'km-equal-2', companyId: companyA, vehicleId: 'veh-3', kmValue: 20000, recordDate: '2026-08-20', readingType: 'PERIODIC', createdAt: '2026-08-20T10:00:00.000Z' },
  ];

  // KM-01: apenas leituras dentro do periodo e da mesma empresa contam (53500 - 50000 = 3500)
  assert.equal(
    computeKmTraveledInPeriod(kmRecords, companyA, 'veh-1', '2026-08-01', '2026-08-31'),
    3500,
    'KM-01 must compute delta exclusively from in-period tenant readings'
  );
  // KM-02: menos de 2 leituras no periodo -> 0 (nao vaza leitura de outro mes/tenant)
  assert.equal(
    computeKmTraveledInPeriod(kmRecords, companyA, 'veh-2', '2026-08-01', '2026-08-31'),
    0,
    'KM-02 single in-period reading must return 0'
  );
  // KM-03: leituras iguais no periodo -> 0 sem divisao por zero
  assert.equal(
    computeKmTraveledInPeriod(kmRecords, companyA, 'veh-3', '2026-08-01', '2026-08-31'),
    0,
    'KM-03 equal readings must return 0'
  );

  // KM-04: guarda de regime em getFleetProfitability rejeita PREDICTED antes de tocar repositorios
  let repoTouched = 0;
  const guardedCtx = {
    getVehicleRepo: () => { repoTouched += 1; throw new Error('must not touch vehicle repo'); },
    getTransactionRepo: () => { repoTouched += 1; throw new Error('must not touch tx repo'); },
    getPayableRepo: () => { repoTouched += 1; throw new Error('must not touch pay repo'); },
    getReceivableRepo: () => { repoTouched += 1; throw new Error('must not touch rec repo'); },
    getKmRecordRepo: () => { repoTouched += 1; throw new Error('must not touch km repo'); },
  } as unknown as ITransactionContext;
  await assert.rejects(
    () => ProfitabilityService.getFleetProfitability(companyA, '2026-08-01', '2026-08-31', AccountingRegime.PREDICTED, guardedCtx),
    /Unsupported accounting regime/,
    'KM-04 unsupported regime must fail before accessing repositories'
  );
  assert.equal(repoTouched, 0, 'KM-04 must touch zero repositories for unsupported regime');
}

function testDreStatementCashVsAccrual(): void {
  const baseReport: DREReport = {
    periodStart: '2026-08-01',
    periodEnd: '2026-08-31',
    regime: AccountingRegime.CASH,
    grossRevenue: { code: '1', description: '1. Receita Bruta', amount: 4200 },
    deductions: { code: '2', description: '2. Deduções', amount: 0 },
    netRevenue: { code: '3', description: '3. Receita Líquida', amount: 4200, isTotal: true },
    directCosts: { code: '4', description: '4. Custos Diretos', amount: 1200 },
    grossProfit: { code: '5', description: '5. Lucro Bruto', amount: 3000, isTotal: true },
    operatingExpenses: { code: '6', description: '6. Despesas Operacionais', amount: 0 },
    operatingProfit: { code: '7', description: '7. Resultado Operacional', amount: 3000, isTotal: true },
    financialResult: { code: '8', description: '8. Resultado Financeiro', amount: 0 },
    netIncome: { code: '9', description: '9. Lucro Líquido', amount: 3000, isTotal: true },
    netProfit: 3000,
    breakdown: {
      maintenanceCosts: 700,
      insuranceCosts: 300,
      trackerCosts: 100,
      trafficTicketCosts: 50,
      otherCosts: 50,
    },
  };

  // DRE-CASH-01: Regime de Caixa sem ajustes omite linhas sempre-zero e Resultado operacional duplicado
  const cashText = visibleText(renderToStaticMarkup(createElement(DREStatement, { report: baseReport })));
  assert.match(cashText, /Resultado Gerencial — Caixa/);
  assert.match(cashText, /Receita operacional bruta/);
  assert.match(cashText, /Custos e despesas dos lançamentos/);
  assert.match(cashText, /Resultado Líquido do Período/);
  assert.doesNotMatch(cashText, /Despesas operacionais adicionais/, 'CASH must omit always-zero operating expenses line');
  assert.doesNotMatch(cashText, /Deduções da receita/, 'CASH must omit always-zero deductions line');
  assert.doesNotMatch(cashText, /Resultado financeiro/, 'CASH must omit always-zero financial result line');
  assert.doesNotMatch(cashText, /Resultado operacional/, 'CASH must omit duplicate Resultado operacional when equal to net result');

  // DRE-ACCRUAL-01: Regime de Competencia mantem todas as linhas contabeis
  const accrualText = visibleText(
    renderToStaticMarkup(createElement(DREStatement, { report: { ...baseReport, regime: AccountingRegime.ACCRUAL } }))
  );
  assert.match(accrualText, /DRE Gerencial/);
  assert.match(accrualText, /Despesas operacionais adicionais/);
  assert.match(accrualText, /Deduções da receita/);
  assert.match(accrualText, /Resultado operacional/);
  assert.match(accrualText, /Resultado financeiro/);
  assert.match(accrualText, /Resultado Líquido do Período/);

  // DRE-CASH-NONZERO-01: se algum ajuste nao for zero no futuro, ele nao pode ser escondido
  const cashWithAdjustmentText = visibleText(
    renderToStaticMarkup(
      createElement(DREStatement, {
        report: { ...baseReport, financialResult: { code: '8', description: '8', amount: 150 }, netProfit: 3150 },
      })
    )
  );
  assert.match(cashWithAdjustmentText, /Resultado financeiro/, 'Non-zero adjustment must stay visible even in CASH');
}

async function setupPgliteWithMigrations(): Promise<void> {
  const client = (db as unknown as { $client?: { exec?: (sqlText: string) => Promise<unknown> } }).$client;
  assert.ok(client && typeof client.exec === 'function', 'PGlite client required for real SQL migration tests');
  for (const file of readdirSync('drizzle').filter((name) => name.endsWith('.sql')).sort()) {
    try {
      await client.exec(readFileSync(`drizzle/${file}`, 'utf8'));
    } catch {
      // migration ja aplicada nesta sessao PGlite
    }
  }
}

async function testHttpAndDatabaseIntegration(): Promise<void> {
  await setupPgliteWithMigrations();

  const companyA = 'autoerp58-http-co-a';
  const companyB = 'autoerp58-http-co-b';
  const adminId = 'autoerp58-admin-a';
  const vehA1 = 'autoerp58-veh-a1';
  const vehA2 = 'autoerp58-veh-a2';
  const vehA3Archived = 'autoerp58-veh-a3-arch';
  const vehA4SoldActive = 'autoerp58-veh-a4-sold';
  const vehB1 = 'autoerp58-veh-b1';

  await db.execute(sql`DELETE FROM vehicle_km_records WHERE company_id IN (${companyA}, ${companyB})`);
  await db.execute(sql`DELETE FROM financial_transactions WHERE company_id IN (${companyA}, ${companyB})`);
  await db.execute(sql`DELETE FROM account_receivables WHERE company_id IN (${companyA}, ${companyB})`);
  await db.execute(sql`DELETE FROM account_payables WHERE company_id IN (${companyA}, ${companyB})`);
  await db.execute(sql`DELETE FROM payment_methods WHERE company_id IN (${companyA}, ${companyB})`);
  await db.execute(sql`DELETE FROM financial_accounts WHERE company_id IN (${companyA}, ${companyB})`);
  await db.execute(sql`DELETE FROM financial_categories WHERE company_id IN (${companyA}, ${companyB})`);
  await db.execute(sql`DELETE FROM vehicles WHERE company_id IN (${companyA}, ${companyB})`);
  await db.execute(sql`DELETE FROM users WHERE company_id IN (${companyA}, ${companyB})`);
  await db.execute(sql`DELETE FROM companies WHERE id IN (${companyA}, ${companyB})`);

  await db.execute(sql`
    INSERT INTO companies (id, name, status, created_at, updated_at)
    VALUES (${companyA}, 'AutoERP58 Co A', 'ACTIVE', NOW(), NOW()),
           (${companyB}, 'AutoERP58 Co B', 'ACTIVE', NOW(), NOW())
  `);
  await db.execute(sql`
    INSERT INTO users (id, company_id, name, email, role, active, created_at, updated_at)
    VALUES (${adminId}, ${companyA}, 'Admin 58', 'admin58@autoerp.test', 'ADMIN', true, NOW(), NOW())
  `);
  await db.execute(sql`
    INSERT INTO financial_accounts (id, company_id, name, type, initial_balance, current_balance, status, created_at, updated_at)
    VALUES ('autoerp58-acc-a', ${companyA}, 'Conta A', 'BANK', 0, 0, 'ACTIVE', NOW(), NOW()),
           ('autoerp58-acc-b', ${companyB}, 'Conta B', 'BANK', 0, 0, 'ACTIVE', NOW(), NOW())
  `);
  await db.execute(sql`
    INSERT INTO payment_methods (id, company_id, name, type, active)
    VALUES ('autoerp58-pm-a', ${companyA}, 'PIX', 'PIX', true),
           ('autoerp58-pm-b', ${companyB}, 'PIX', 'PIX', true)
  `);
  await db.execute(sql`
    INSERT INTO financial_categories (id, company_id, name, type, active, created_at, updated_at)
    VALUES ('autoerp58-cat-inc-a', ${companyA}, 'Aluguel', 'INCOME', true, NOW(), NOW()),
           ('autoerp58-cat-exp-a', ${companyA}, 'Manutencao', 'EXPENSE', true, NOW(), NOW()),
           ('autoerp58-cat-inc-b', ${companyB}, 'Aluguel B', 'INCOME', true, NOW(), NOW())
  `);

  await db.execute(sql`
    INSERT INTO vehicles (id, company_id, plate, renavam, brand, model, status, is_archived, current_km, created_at, updated_at)
    VALUES
      (${vehA1}, ${companyA}, 'AAA1A11', 'REN58A1', 'Fiat', 'Argo', ${VehicleStatus.RENTED}, false, 53500, NOW(), NOW()),
      (${vehA2}, ${companyA}, 'BBB2B22', 'REN58A2', 'VW', 'Polo', ${VehicleStatus.AVAILABLE}, false, 12000, NOW(), NOW()),
      (${vehA3Archived}, ${companyA}, 'CCC3C33', 'REN58A3', 'GM', 'Onix', ${VehicleStatus.ARCHIVED}, true, 30000, NOW(), NOW()),
      (${vehA4SoldActive}, ${companyA}, 'DDD4D44', 'REN58A4', 'Hyundai', 'HB20', ${VehicleStatus.SOLD}, false, 82000, NOW(), NOW()),
      (${vehB1}, ${companyB}, 'EEE5E55', 'REN58B1', 'Toyota', 'Yaris', ${VehicleStatus.RENTED}, false, 90000, NOW(), NOW())
  `);

  // KM records: vehA1 percorreu 3500 km em agosto (50000 -> 53500);
  // leitura de julho (48000) e de outro tenant nao devem entrar.
  // vehA2 tem apenas 1 leitura em agosto -> kmTraveledPeriod = 0.
  await db.execute(sql`
    INSERT INTO vehicle_km_records (id, company_id, vehicle_id, km_value, record_date, reading_type, notes, created_at)
    VALUES
      ('km58-a1-jul', ${companyA}, ${vehA1}, 48000, '2026-07-28', 'PERIODIC', 'Julho', '2026-07-28T10:00:00Z'),
      ('km58-a1-1', ${companyA}, ${vehA1}, 50000, '2026-08-01', 'CHECK_OUT', 'Inicio agosto', '2026-08-01T10:00:00Z'),
      ('km58-a1-2', ${companyA}, ${vehA1}, 53500, '2026-08-29', 'CHECK_IN', 'Fim agosto', '2026-08-29T10:00:00Z'),
      ('km58-a2-1', ${companyA}, ${vehA2}, 12000, '2026-08-10', 'PERIODIC', 'Unica', '2026-08-10T10:00:00Z'),
      ('km58-b1-1', ${companyB}, ${vehB1}, 10000, '2026-08-01', 'CHECK_OUT', 'B1', '2026-08-01T10:00:00Z'),
      ('km58-b1-2', ${companyB}, ${vehB1}, 25000, '2026-08-29', 'CHECK_IN', 'B2', '2026-08-29T10:00:00Z')
  `);

  // Titulos e transacoes em agosto de 2026:
  // vehA1: R$ 2800 receita (CASH & ACCRUAL), R$ 700 manutencao (CASH & ACCRUAL) -> lucro 2100, rec/km 0.80, custo/km 0.20
  // vehA4 (SOLD com movimento no periodo): R$ 500 receita, R$ 900 despesa -> lucro -400
  // vehA2: R$ 0 receita, R$ 0 despesa -> lucro 0
  // vehB1 (outro tenant): R$ 9900 -> nunca vaza para companyA
  await db.execute(sql`
    INSERT INTO account_receivables (
      id, company_id, origin_type, origin_id, vehicle_id, category_id, description,
      original_amount, discount_amount, fine_amount, interest_amount, additional_amount,
      updated_amount, paid_amount, balance_amount, due_date, competence_date, status, idempotency_key, created_at, updated_at
    ) VALUES
      ('rec58-a1', ${companyA}, ${OriginType.CONTRACT_RENT}, 'cnt-1', ${vehA1}, 'autoerp58-cat-inc-a', 'Locacao agosto',
       2800, 0, 0, 0, 0, 2800, 2800, 0, '2026-08-15', '2026-08-15', ${ObligationStatus.PAID}, 'rec58-a1', NOW(), NOW()),
      ('rec58-a4', ${companyA}, ${OriginType.CONTRACT_RENT}, 'cnt-4', ${vehA4SoldActive}, 'autoerp58-cat-inc-a', 'Locacao HB20',
       500, 0, 0, 0, 0, 500, 500, 0, '2026-08-05', '2026-08-05', ${ObligationStatus.PAID}, 'rec58-a4', NOW(), NOW()),
      ('rec58-b1', ${companyB}, ${OriginType.CONTRACT_RENT}, 'cnt-b', ${vehB1}, 'autoerp58-cat-inc-b', 'Locacao B',
       9900, 0, 0, 0, 0, 9900, 9900, 0, '2026-08-15', '2026-08-15', ${ObligationStatus.PAID}, 'rec58-b1', NOW(), NOW())
  `);

  await db.execute(sql`
    INSERT INTO account_payables (
      id, company_id, origin_type, origin_id, vehicle_id, category_id, description,
      original_amount, discount_amount, fine_amount, interest_amount, additional_amount,
      updated_amount, paid_amount, balance_amount, due_date, competence_date, status, idempotency_key, created_at, updated_at
    ) VALUES
      ('pay58-a1', ${companyA}, ${OriginType.MAINTENANCE}, 'wo-1', ${vehA1}, 'autoerp58-cat-exp-a', 'Manutencao Argo',
       700, 0, 0, 0, 0, 700, 700, 0, '2026-08-18', '2026-08-18', ${ObligationStatus.PAID}, 'pay58-a1', NOW(), NOW()),
      ('pay58-a4', ${companyA}, ${OriginType.MAINTENANCE}, 'wo-4', ${vehA4SoldActive}, 'autoerp58-cat-exp-a', 'Manutencao HB20',
       900, 0, 0, 0, 0, 900, 900, 0, '2026-08-10', '2026-08-10', ${ObligationStatus.PAID}, 'pay58-a4', NOW(), NOW())
  `);

  await db.execute(sql`
    INSERT INTO financial_transactions (
      id, company_id, type, amount, transaction_date, competence_date, description,
      financial_account_id, payment_method_id, receivable_id, payable_id, vehicle_id, is_reversed, created_by_id, idempotency_key, created_at, updated_at
    ) VALUES
      ('tx58-a1-inc', ${companyA}, ${TransactionType.INCOME}, 2800, '2026-08-15', '2026-08-15', 'Recebimento locacao',
       'autoerp58-acc-a', 'autoerp58-pm-a', 'rec58-a1', NULL, ${vehA1}, false, ${adminId}, 'tx58-a1-inc', NOW(), NOW()),
      ('tx58-a1-exp', ${companyA}, ${TransactionType.EXPENSE}, 700, '2026-08-18', '2026-08-18', 'Pagamento manutencao',
       'autoerp58-acc-a', 'autoerp58-pm-a', NULL, 'pay58-a1', ${vehA1}, false, ${adminId}, 'tx58-a1-exp', NOW(), NOW()),
      ('tx58-a4-inc', ${companyA}, ${TransactionType.INCOME}, 500, '2026-08-05', '2026-08-05', 'Recebimento HB20',
       'autoerp58-acc-a', 'autoerp58-pm-a', 'rec58-a4', NULL, ${vehA4SoldActive}, false, ${adminId}, 'tx58-a4-inc', NOW(), NOW()),
      ('tx58-a4-exp', ${companyA}, ${TransactionType.EXPENSE}, 900, '2026-08-10', '2026-08-10', 'Pagamento manutencao HB20',
       'autoerp58-acc-a', 'autoerp58-pm-a', NULL, 'pay58-a4', ${vehA4SoldActive}, false, ${adminId}, 'tx58-a4-exp', NOW(), NOW()),
      ('tx58-b1-inc', ${companyB}, ${TransactionType.INCOME}, 9900, '2026-08-15', '2026-08-15', 'Recebimento B',
       'autoerp58-acc-b', 'autoerp58-pm-b', 'rec58-b1', NULL, ${vehB1}, false, ${adminId}, 'tx58-b1-inc', NOW(), NOW())
  `);

  const actors: Record<string, AuthenticatedPrincipal> = {
    driver: { companyId: companyA, userId: 'u-drv', name: 'Driver', role: 'DRIVER', permissions: [] },
    readonly: { companyId: companyA, userId: 'u-ro', name: 'Readonly', role: 'READONLY', permissions: [] },
    operational: { companyId: companyA, userId: 'u-op', name: 'Operational', role: 'OPERATIONAL', permissions: [] },
    admin: { companyId: companyA, userId: adminId, name: 'Admin 58', role: 'ADMIN', permissions: ['*'] },
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const key = req.header('x-test-actor');
    if (key && actors[key]) (req as express.Request & { principal?: AuthenticatedPrincipal }).principal = actors[key];
    next();
  });
  registerFinanceRoutes(app);

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  try {
    // HTTP-AUTH-01: sem sessao -> 401
    const unauth = await fetch(`${base}/api/finance/reports/fleet-profitability?start=2026-08-01&end=2026-08-31&regime=CASH`);
    assert.equal(unauth.status, 401, 'HTTP-AUTH-01 must reject unauthenticated fleet-profitability');

    // HTTP-AUTH-02: papeis sem VIEW_FINANCE -> 403
    for (const actorKey of ['driver', 'readonly', 'operational']) {
      const denied = await fetch(`${base}/api/finance/reports/fleet-profitability?start=2026-08-01&end=2026-08-31&regime=CASH`, {
        headers: { 'x-test-actor': actorKey },
      });
      assert.equal(denied.status, 403, `HTTP-AUTH-02 ${actorKey} without VIEW_FINANCE must receive 403`);
    }

    // HTTP-AUTH-03: parametros invalidos -> 400
    const badRange = await fetch(`${base}/api/finance/reports/fleet-profitability?start=2026-09-01&end=2026-08-31&regime=CASH`, {
      headers: { 'x-test-actor': 'admin' },
    });
    assert.equal(badRange.status, 400, 'HTTP-AUTH-03 start > end must return 400');

    const badRegime = await fetch(`${base}/api/finance/reports/fleet-profitability?start=2026-08-01&end=2026-08-31&regime=PREDICTED`, {
      headers: { 'x-test-actor': 'admin' },
    });
    assert.equal(badRegime.status, 400, 'HTTP-AUTH-03 unsupported regime must return 400');

    // HTTP-FLEET-01: CASH via rota HTTP + Postgres/PGlite real
    const fleetRes = await fetch(`${base}/api/finance/reports/fleet-profitability?start=2026-08-01&end=2026-08-31&regime=CASH`, {
      headers: { 'x-test-actor': 'admin' },
    });
    assert.equal(fleetRes.status, 200);
    const fleetBody = await fleetRes.json() as { items: VehicleProfitabilityReport[] };
    assert.equal(fleetBody.items.length, 3, 'HTTP-FLEET-01 must include active vehicles + sold vehicle with activity, excluding inactive archived and other tenant');
    assert.deepEqual(
      fleetBody.items.map((item) => item.vehicleId),
      [vehA1, vehA2, vehA4SoldActive],
      'HTTP-FLEET-01 must rank descending by netProfit (2100 > 0 > -400)'
    );

    const a1Row = fleetBody.items[0];
    assert.equal(a1Row.plate, 'AAA1A11');
    assert.equal(a1Row.kmTraveledPeriod, 3500);
    assert.equal(a1Row.totalIncome, 2800);
    assert.equal(a1Row.totalExpense, 700);
    assert.equal(a1Row.netProfit, 2100);
    assert.equal(a1Row.revenuePerKm, 0.8);
    assert.equal(a1Row.costPerKm, 0.2);

    const a2Row = fleetBody.items[1];
    assert.equal(a2Row.kmTraveledPeriod, 0);
    assert.equal(a2Row.revenuePerKm, 0);
    assert.equal(a2Row.costPerKm, 0);

    // HTTP-VEHICLE-01: detalhe individual bate exatamente com a linha do comparativo
    const singleRes = await fetch(`${base}/api/finance/reports/vehicle-profitability?vehicleId=${vehA1}&start=2026-08-01&end=2026-08-31&regime=CASH`, {
      headers: { 'x-test-actor': 'admin' },
    });
    assert.equal(singleRes.status, 200);
    const singleBody = await singleRes.json() as { report: VehicleProfitabilityReport };
    assert.deepEqual(singleBody.report, a1Row, 'HTTP-VEHICLE-01 individual report must match comparative row');

    // UI-PROFIT-01: VehicleProfitabilityBreakdown renderiza KM real, Receita/km e Custo/km quando > 0 e Nao calculavel quando 0
    const breakdownWithKm = visibleText(
      renderToStaticMarkup(createElement(VehicleProfitabilityBreakdown, { report: singleBody.report }))
    );
    assert.match(breakdownWithKm, /3\.500 km/);
    assert.match(breakdownWithKm, /Receita por KM\s*R\$\s*0,80/);
    assert.match(breakdownWithKm, /Custo por KM\s*R\$\s*0,20/);

    const breakdownNoKm = visibleText(
      renderToStaticMarkup(createElement(VehicleProfitabilityBreakdown, { report: a2Row }))
    );
    assert.match(breakdownNoKm, /0 km/);
    assert.match(breakdownNoKm, /Receita por KM\s*Não calculável/);
    assert.match(breakdownNoKm, /Custo por KM\s*Não calculável/);

    // HTTP-FLEET-02: ACCRUAL tambem retorna KM e valores por competencia corretos
    const accrualRes = await fetch(`${base}/api/finance/reports/fleet-profitability?start=2026-08-01&end=2026-08-31&regime=ACCRUAL`, {
      headers: { 'x-test-actor': 'admin' },
    });
    assert.equal(accrualRes.status, 200);
    const accrualBody = await accrualRes.json() as { items: VehicleProfitabilityReport[] };
    assert.equal(accrualBody.items[0].kmTraveledPeriod, 3500);
    assert.equal(accrualBody.items[0].revenuePerKm, 0.8);
    assert.equal(accrualBody.items[0].costPerKm, 0.2);

    // Confirma via SQL que apenas os dados esperados existem na PGlite
    const kmRows = rows(await db.execute(sql`SELECT count(*)::int AS n FROM vehicle_km_records WHERE company_id = ${companyA}`));
    assert.equal(kmRows[0].n, 4);
  } finally {
    server.close();
    server.closeAllConnections?.();
  }
}

async function main(): Promise<void> {
  await testPureKmAndFleetDomain();
  testDreStatementCashVsAccrual();
  await testHttpAndDatabaseIntegration();
  console.log('AUTOERP-58 profitability KM, fleet comparative and Cash DRE regression: PASS');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
