/**
 * PH-123 — Cascata de cancelamento da multa, medida contra o banco.
 *
 * POR QUE ESTE ARQUIVO EXISTE, E POR QUE ELE NAO E ESTATICO:
 * O runner irmao (src/domain/finance/__tests__/trafficTicketFinancialCancellationGuardTestRunner.ts)
 * prova que o financeiro NAO cancela titulo de multa, e prova bem. Mas ele nunca executa
 * TrafficTicketAuthorityService.cancel, entao o outro lado do card -- "cancelar a multa CONTINUA
 * cancelando os titulos em cascata e leva o ticket a CANCELLED" -- ficava sem vigia nenhum.
 * Medido em 2026-11-02 e de novo em 2026-12-21: removendo a terceira chamada da cascata em
 * trafficTicketAuthority.ts:428 (cancelPayableIfOpen do payableId, o titulo do ORGAO), aquele runner
 * seguia em PASS (11/11), EXIT=0. E exatamente o estado orfao do tenant do Marcos (ticket 1211435648,
 * base_payable e8805697 cancelado com o ticket ainda dizendo "Cobranca gerada ao motorista").
 *
 * O runner irmao NAO PODE hospedar este caso: ele roda sobre seed em memoria, e
 * TrafficTicketAuthorityService.cancel usa UnitOfWork, que e Postgres-only (src/db/uow.ts importa
 * apenas repositorios Postgres). Por isso aqui se usa PGlite com as migrations reais de drizzle/*.sql,
 * o mesmo padrao do teste do PH-092.
 *
 * Os dois tickets cobrem as TRES chamadas da cascata:
 *   ticket DRIVER       -> payableId (orgao) + receivableId
 *   ticket UNIDENTIFIED -> payableId (orgao) + nicPayableId
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { db } from '../../db';
import { TrafficTicketAuthorityService } from '../trafficTicketAuthority';
import { ObligationStatus, TicketResponsibility, TicketStatus } from '../../types/enums';
import type { AuthenticatedPrincipal } from '../auth';

const company = 'ph123-cascade-co';
const adminId = 'ph123-cascade-admin';
const vehicleId = 'ph123-cascade-veh';
const driverId = 'ph123-cascade-drv';
const expenseCategory = 'ph123-cascade-cat-exp';
const incomeCategory = 'ph123-cascade-cat-inc';

const admin: AuthenticatedPrincipal = {
  companyId: company, userId: adminId, name: 'PH123 Admin', role: 'ADMIN', permissions: ['*'],
};

function rows(result: unknown): any[] {
  const value = result as { rows?: unknown };
  return Array.isArray(value?.rows) ? value.rows : (Array.isArray(result) ? (result as any[]) : []);
}

async function statusOfPayable(id: string): Promise<string | undefined> {
  const found = rows(await db.execute(sql`SELECT status FROM account_payables WHERE id = ${id}`))[0];
  return found?.status;
}

async function statusOfReceivable(id: string): Promise<string | undefined> {
  const found = rows(await db.execute(sql`SELECT status FROM account_receivables WHERE id = ${id}`))[0];
  return found?.status;
}

async function setup(): Promise<void> {
  const client = (db as any).$client;
  if (client && typeof client.exec === 'function') {
    for (const file of readdirSync('drizzle').filter((name) => name.endsWith('.sql')).sort()) {
      try { await client.exec(readFileSync(`drizzle/${file}`, 'utf8')); } catch { /* migration ja aplicada */ }
    }
  }

  // Limpeza na propria execucao (regra 3.7-i). audit_logs NAO entra: a trigger prevent_audit_modification
  // proibe DELETE na auditoria, e esta certa em proibir. O banco inteiro aqui e PGlite efemero
  // (ALLOW_EPHEMERAL_PGLITE), entao nada deste teste toca banco de producao nem sobrevive ao processo.
  await db.execute(sql`DELETE FROM account_receivables WHERE company_id = ${company}`);
  await db.execute(sql`DELETE FROM account_payables WHERE company_id = ${company}`);
  await db.execute(sql`DELETE FROM traffic_tickets WHERE company_id = ${company}`);

  await db.execute(sql`INSERT INTO companies (id, name, status, created_at, updated_at)
    VALUES (${company}, 'PH123 Cascade Co', 'ACTIVE', NOW(), NOW()) ON CONFLICT (id) DO NOTHING`);
  await db.execute(sql`INSERT INTO users (id, company_id, name, email, role, active, created_at, updated_at)
    VALUES (${adminId}, ${company}, 'PH123 Admin', 'ph123-admin@cascade.test', 'ADMIN', true, NOW(), NOW())
    ON CONFLICT (id) DO NOTHING`);
  await db.execute(sql`INSERT INTO vehicles (id, company_id, plate, renavam, status, current_km, created_at, updated_at)
    VALUES (${vehicleId}, ${company}, 'PHC1C23', 'PH123-RENAVAM', 'AVAILABLE', 1000, NOW(), NOW())
    ON CONFLICT (id) DO NOTHING`);
  await db.execute(sql`INSERT INTO drivers (id, company_id, name, cpf, cnh, active, birth_date, phone, whatsapp, cnh_category, cnh_expiration, app_platforms, status, is_archived, created_at, updated_at)
    VALUES (${driverId}, ${company}, 'PH123 Motorista', '12312312312', 'PH123-CNH', true, '1990-01-01', '11999990123', '11999990123', 'B', '2030-01-01', ARRAY[]::text[], 'ACTIVE', false, NOW(), NOW())
    ON CONFLICT (id) DO NOTHING`);
  await db.execute(sql`INSERT INTO financial_categories (id, company_id, name, type, active, created_at, updated_at)
    VALUES (${expenseCategory}, ${company}, 'Multas PH123', 'EXPENSE', true, NOW(), NOW()),
           (${incomeCategory}, ${company}, 'Reembolso Multas PH123', 'INCOME', true, NOW(), NOW())
    ON CONFLICT (id) DO NOTHING`);
}

function baseInput(autoNumber: string, responsibility: TicketResponsibility) {
  return {
    vehicleId, autoNumber, organName: 'DETRAN-SP', infractionCode: '745-50',
    description: 'Cenario PH-123 cascata de cancelamento',
    infractionDate: '2026-11-01', infractionTime: '14:35', dueDate: '2026-12-10',
    originalAmount: 293.47, points: 4, responsibility,
    baseExpenseCategoryId: expenseCategory,
  };
}

async function run(): Promise<void> {
  await setup();
  console.log('--- PH-123: cascata de cancelamento da multa, medida no banco ---');

  // =====================================================================
  // CASO 1 — ticket do MOTORISTA: payableId (orgao) + receivableId
  // =====================================================================
  const created = await TrafficTicketAuthorityService.create(admin, {
    ...baseInput('PH123CASCATADRV', TicketResponsibility.DRIVER),
    driverId, driverIncomeCategoryId: incomeCategory,
  });

  const driverTicketId = created.item.id;
  const basePayableId = created.item.payableId;
  const receivableId = created.item.receivableId;

  assert.ok(basePayableId, 'TT-CASCADE-01a: o ticket do motorista deve nascer com o titulo do orgao (payableId)');
  assert.ok(receivableId, 'TT-CASCADE-01b: o ticket do motorista deve nascer com o recebivel do motorista (receivableId)');
  assert.equal(created.item.status, TicketStatus.CHARGED_DRIVER,
    'TT-CASCADE-01c: o ticket do motorista deve nascer em CHARGED_DRIVER');
  assert.equal(await statusOfPayable(basePayableId!), ObligationStatus.PENDING,
    'TT-CASCADE-01d: o titulo do orgao deve nascer PENDING');
  assert.equal(await statusOfReceivable(receivableId!), ObligationStatus.PENDING,
    'TT-CASCADE-01e: o recebivel do motorista deve nascer PENDING');
  console.log('  [PASS] TT-CASCADE-01: ticket DRIVER criado com os 2 titulos PENDING e status CHARGED_DRIVER');

  await TrafficTicketAuthorityService.cancel(admin, driverTicketId, 'Cancelamento da multa pela tela de Multas');

  // ESTA e a asserçao que faltava: o titulo do ORGAO tem de cair junto.
  // Removendo `await cancelPayableIfOpen(tx,principal,current.payableId)` de
  // trafficTicketAuthority.ts:428, este assert fica VERMELHO.
  assert.equal(await statusOfPayable(basePayableId!), ObligationStatus.CANCELLED,
    'TT-CASCADE-02: cancelar a multa deve cancelar o titulo do ORGAO (payableId) -- e o estado orfao do ticket 1211435648');
  assert.equal(await statusOfReceivable(receivableId!), ObligationStatus.CANCELLED,
    'TT-CASCADE-03: cancelar a multa deve cancelar o recebivel do motorista (receivableId)');

  const driverAfter = rows(await db.execute(
    sql`SELECT status, cancel_reason, cancelled_at FROM traffic_tickets WHERE id = ${driverTicketId}`
  ))[0];
  assert.equal(driverAfter?.status, TicketStatus.CANCELLED,
    'TT-CASCADE-04: o ticket deve terminar em CANCELLED, nao em CHARGED_DRIVER');
  assert.ok(driverAfter?.cancelled_at, 'TT-CASCADE-05: o ticket cancelado deve ter cancelled_at carimbado');
  console.log('  [PASS] TT-CASCADE-02..05: cancelar a multa cancelou ORGAO + MOTORISTA e levou o ticket a CANCELLED');

  // =====================================================================
  // CASO 2 — ticket NAO IDENTIFICADO: payableId (orgao) + nicPayableId
  // Cobre a 2a chamada da cascata, que o caso 1 nao exercita.
  // =====================================================================
  const createdNic = await TrafficTicketAuthorityService.create(admin, {
    ...baseInput('PH123CASCATANIC', TicketResponsibility.UNIDENTIFIED),
    nicAmount: 130.16, nicExpenseCategoryId: expenseCategory,
  });

  const nicTicketId = createdNic.item.id;
  const nicBasePayableId = createdNic.item.payableId;
  const nicPayableId = createdNic.item.nicPayableId;

  assert.ok(nicBasePayableId, 'TT-CASCADE-06a: o ticket NIC deve nascer com o titulo do orgao');
  assert.ok(nicPayableId, 'TT-CASCADE-06b: o ticket NIC deve nascer com o titulo de NIC');
  assert.equal(await statusOfPayable(nicPayableId!), ObligationStatus.PENDING,
    'TT-CASCADE-06c: o titulo de NIC deve nascer PENDING');
  console.log('  [PASS] TT-CASCADE-06: ticket UNIDENTIFIED criado com titulo do orgao + titulo de NIC');

  await TrafficTicketAuthorityService.cancel(admin, nicTicketId, 'Cancelamento da multa NIC pela tela de Multas');

  assert.equal(await statusOfPayable(nicBasePayableId!), ObligationStatus.CANCELLED,
    'TT-CASCADE-07: cancelar a multa NIC deve cancelar o titulo do ORGAO');
  assert.equal(await statusOfPayable(nicPayableId!), ObligationStatus.CANCELLED,
    'TT-CASCADE-08: cancelar a multa NIC deve cancelar o titulo de NIC (nicPayableId)');

  const nicAfter = rows(await db.execute(
    sql`SELECT status FROM traffic_tickets WHERE id = ${nicTicketId}`
  ))[0];
  assert.equal(nicAfter?.status, TicketStatus.CANCELLED, 'TT-CASCADE-09: o ticket NIC deve terminar em CANCELLED');
  console.log('  [PASS] TT-CASCADE-07..09: cancelar a multa NIC cancelou ORGAO + NIC e levou o ticket a CANCELLED');

  // =====================================================================
  // CASO 3 — idempotencia (regra 3.7-f): cancelar de novo nao quebra nem duplica
  // =====================================================================
  await TrafficTicketAuthorityService.cancel(admin, driverTicketId, 'Segunda tentativa de cancelamento');
  const twice = rows(await db.execute(
    sql`SELECT count(*)::int AS total FROM traffic_tickets WHERE company_id = ${company} AND status = ${TicketStatus.CANCELLED}`
  ))[0];
  assert.equal(Number(twice?.total), 2, 'TT-CASCADE-10: cancelar duas vezes nao pode criar nem duplicar ticket');
  console.log('  [PASS] TT-CASCADE-10: segundo cancelamento e inerte (2 tickets cancelados, sem duplicata)');

  // Limpeza: o teste nao deixa residuo (regra 3.7-i).
  await db.execute(sql`DELETE FROM account_receivables WHERE company_id = ${company}`);
  await db.execute(sql`DELETE FROM account_payables WHERE company_id = ${company}`);
  await db.execute(sql`DELETE FROM traffic_tickets WHERE company_id = ${company}`);

  console.log('PH-123 trafficTicketCancellationCascadeRegression: PASS (10/10)');
}

run().catch((error) => {
  console.error('PH-123 FALHA na cascata de cancelamento da multa:', error);
  process.exit(1);
});
