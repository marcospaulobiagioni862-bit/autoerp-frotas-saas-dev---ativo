import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import express from 'express';
import { createServer } from 'node:http';
import { sql } from 'drizzle-orm';
import { UnitOfWork } from '../../db/uow';
import { vehicles, accountPayables, financialCategories } from '../../db/schema';
import { registerVehicleTaxCalendarRoutes } from '../vehicleTaxCalendarRoutes';
import { VehicleTaxCalendarAuthority, OFFICIAL_SP_SCHEDULES } from '../vehicleTaxCalendarAuthority';

function assertIsoWeekday(isoDate: string, label: string): void {
  assert.match(isoDate, /^\d{4}-\d{2}-\d{2}$/, `${label}: formato ISO inválido (${isoDate})`);
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  assert.equal(Number.isNaN(parsed.getTime()), false, `${label}: data inválida (${isoDate})`);
  assert.equal(parsed.toISOString().slice(0, 10), isoDate, `${label}: data inexistente (${isoDate})`);
  const day = parsed.getUTCDay();
  assert.ok(day !== 0 && day !== 6, `${label}: data ${isoDate} cai em fim de semana`);
}

function assertOfficialSpScheduleInvariants(): void {
  // Oráculo explícito para o exercício 2027: Decreto Estadual nº 70.960/2026 (Sefaz-SP) e Portaria Normativa Detran-SP nº 17/2023
  const expected2027 = {
    ipva: {
      '1': { cotaUnica: '2027-01-11', parcelas: ['2027-01-11', '2027-02-11', '2027-03-11', '2027-04-12', '2027-05-11'] },
      '2': { cotaUnica: '2027-01-12', parcelas: ['2027-01-12', '2027-02-12', '2027-03-12', '2027-04-12', '2027-05-12'] },
      '3': { cotaUnica: '2027-01-13', parcelas: ['2027-01-13', '2027-02-15', '2027-03-15', '2027-04-13', '2027-05-13'] },
      '4': { cotaUnica: '2027-01-14', parcelas: ['2027-01-14', '2027-02-15', '2027-03-15', '2027-04-14', '2027-05-14'] },
      '5': { cotaUnica: '2027-01-15', parcelas: ['2027-01-15', '2027-02-15', '2027-03-15', '2027-04-15', '2027-05-17'] },
      '6': { cotaUnica: '2027-01-18', parcelas: ['2027-01-18', '2027-02-18', '2027-03-18', '2027-04-19', '2027-05-18'] },
      '7': { cotaUnica: '2027-01-19', parcelas: ['2027-01-19', '2027-02-19', '2027-03-19', '2027-04-19', '2027-05-19'] },
      '8': { cotaUnica: '2027-01-20', parcelas: ['2027-01-20', '2027-02-22', '2027-03-22', '2027-04-20', '2027-05-20'] },
      '9': { cotaUnica: '2027-01-21', parcelas: ['2027-01-21', '2027-02-22', '2027-03-22', '2027-04-22', '2027-05-21'] },
      '0': { cotaUnica: '2027-01-22', parcelas: ['2027-01-22', '2027-02-22', '2027-03-22', '2027-04-22', '2027-05-24'] },
    },
    licenciamento: {
      '1': '2027-07-30', '2': '2027-07-30',
      '3': '2027-08-31', '4': '2027-08-31',
      '5': '2027-09-30', '6': '2027-09-30',
      '7': '2027-10-29', '8': '2027-10-29',
      '9': '2027-11-30',
      '0': '2027-12-31',
    },
  };

  const schedule2027 = OFFICIAL_SP_SCHEDULES[2027];
  assert.ok(schedule2027, 'Exercício 2027 deve existir em OFFICIAL_SP_SCHEDULES');
  assert.match(schedule2027.source, /70\.960\/2026/, 'Fonte de 2027 deve citar o Decreto nº 70.960/2026');
  assert.deepEqual(schedule2027.ipva, expected2027.ipva, 'IPVA 2027 deve bater exatamente com o Decreto nº 70.960/2026');
  assert.deepEqual(schedule2027.licenciamento, expected2027.licenciamento, 'Licenciamento 2027 deve bater com a Portaria Normativa Detran-SP nº 17/2023');

  // Invariantes estruturais para todos os exercícios homologados
  const digitOrder = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
  for (const [yearKey, schedule] of Object.entries(OFFICIAL_SP_SCHEDULES)) {
    const year = Number(yearKey);
    assert.ok(Number.isInteger(year), `Chave de ano inválida: ${yearKey}`);
    assert.ok(typeof schedule.source === 'string' && schedule.source.trim().length > 0, `source obrigatório para ${year}`);

    const cotaUnicaDays = new Set<string>();
    let prevCota = '';
    for (const digit of digitOrder) {
      const ipva = schedule.ipva[digit];
      assert.ok(ipva, `IPVA ausente para ${year} dígito ${digit}`);
      assertIsoWeekday(ipva.cotaUnica, `IPVA ${year} cota única dígito ${digit}`);
      assert.equal(ipva.cotaUnica.slice(0, 7), `${year}-01`, `IPVA ${year} cota única dígito ${digit} deve cair em janeiro de ${year}`);
      assert.ok(!prevCota || ipva.cotaUnica > prevCota, `IPVA ${year} cota única deve ser estritamente crescente para dígito ${digit}`);
      prevCota = ipva.cotaUnica;
      cotaUnicaDays.add(ipva.cotaUnica);

      assert.equal(ipva.parcelas.length, 5, `IPVA ${year} dígito ${digit} deve ter 5 parcelas`);
      ipva.parcelas.forEach((pDate, idx) => {
        assertIsoWeekday(pDate, `IPVA ${year} parcela ${idx + 1} dígito ${digit}`);
        assert.equal(pDate.slice(0, 4), String(year), `IPVA ${year} parcela ${idx + 1} deve cair no ano ${year}`);
        assert.equal(pDate.slice(5, 7), String(idx + 1).padStart(2, '0'), `IPVA ${year} parcela ${idx + 1} deve cair no mês ${idx + 1}`);
      });

      const licDate = schedule.licenciamento[digit];
      assert.ok(licDate, `Licenciamento ausente para ${year} dígito ${digit}`);
      assertIsoWeekday(licDate, `Licenciamento ${year} dígito ${digit}`);
      assert.equal(licDate.slice(0, 4), String(year), `Licenciamento ${year} dígito ${digit} deve cair no ano ${year}`);
    }

    assert.ok(cotaUnicaDays.size <= 10 && cotaUnicaDays.size === 10, `IPVA ${year} deve ter 10 dias distintos em janeiro`);
  }
}

async function testPresetAndPayables(): Promise<void> {
  const app = express();
  app.use(express.json());

  let currentActor: any = {
    userId: 'admin-user-id',
    companyId: 'company-tax-test',
    name: 'Admin User',
    role: 'ADMIN',
    permissions: ['*'],
  };

  app.use((req, _res, next) => {
    (req as any).principal = currentActor;
    next();
  });

  registerVehicleTaxCalendarRoutes(app);

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Server address unavailable');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const originalRun = UnitOfWork.run;

  const mockCalendarEntries: any[] = [];
  const mockVehicles = [
    {
      id: 'veh-sp-123',
      companyId: 'company-tax-test',
      plate: 'ABC1D23', // Final 3
      registrationState: 'SP',
    },
    {
      id: 'veh-no-digit',
      companyId: 'company-tax-test',
      plate: 'ABCDEFG',
      registrationState: 'SP',
    },
  ];
  let mockAccountPayables: any[] = [];
  const mockCategories: any[] = [
    {
      id: 'cat-doc-1',
      companyId: 'company-tax-test',
      name: 'Documentação e IPVA',
      type: 'EXPENSE',
      active: true,
    },
  ];

  const mockUsers: any[] = [
    {
      id: 'admin-user-id',
      companyId: 'company-tax-test',
      name: 'Admin User',
      role: 'ADMIN',
      active: true,
      permissions: ['*'],
    },
    {
      id: 'inactive-admin-id',
      companyId: 'company-tax-test',
      name: 'Inactive Admin',
      role: 'ADMIN',
      active: false,
      permissions: ['*'],
    },
  ];

  (UnitOfWork as any).run = async (_companyId: string, callback: (ctx: any) => Promise<any>) => {
    const mockCtx = {
      getUserRepo: () => ({
        findById: async (id: string) => mockUsers.find((u) => u.id === id) || null,
      }),
      getRawTransaction: () => ({
        execute: async (query: any) => {
          return { rows: [] };
        },
        select: () => ({
          from: (table: any) => ({
            where: (_cond: any) => {
              const res = table === vehicles
                ? [mockVehicles[0]]
                : table === accountPayables
                ? mockAccountPayables
                : table === financialCategories
                ? mockCategories
                : mockCalendarEntries.filter((e) => e.plateLastDigit === 3 && e.taxType === 'IPVA_PARCELADO');

              return Object.assign(Promise.resolve(res), {
                limit: () => Promise.resolve(res),
                orderBy: () => Promise.resolve(res),
              });
            },
          }),
        }),
        insert: (table: any) => ({
          values: async (data: any) => {
            if (Array.isArray(data)) {
              mockAccountPayables.push(...data);
            } else {
              mockAccountPayables.push(data);
            }
            return [data];
          },
        }),
      }),
    };
    return await callback(mockCtx);
  };

  try {
    // 1. Testa Guarda 403 Forbidden para não-ADMIN nas rotas de mutação
    currentActor = {
      userId: 'driver-user-id',
      companyId: 'company-tax-test',
      name: 'Driver User',
      role: 'OPERATIONAL',
      permissions: ['VIEW_VEHICLE'],
    };

    const forbiddenManualRes = await fetch(`${baseUrl}/api/vehicle-tax-calendar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(forbiddenManualRes.status, 403, 'Rota POST /api/vehicle-tax-calendar deve barrar não-ADMIN com 403');

    const forbiddenPresetRes = await fetch(`${baseUrl}/api/vehicle-tax-calendar/preset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uf: 'SP', referenceYear: 2026 }),
    });
    assert.equal(forbiddenPresetRes.status, 403, 'Rota POST /api/vehicle-tax-calendar/preset deve barrar não-ADMIN com 403');

    const forbiddenPayablesRes = await fetch(`${baseUrl}/api/vehicle-tax-calendar/vehicle/veh-sp-123/generate-payables`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ referenceYear: 2026, taxType: 'IPVA_COTA_UNICA', totalAmount: 1200 }),
    });
    assert.equal(forbiddenPayablesRes.status, 403, 'Rota generate-payables deve barrar usuário sem PAYABLE_MUTATE/ADMIN com 403');

    // 2. Testa autorização como ADMIN
    currentActor = {
      userId: 'admin-user-id',
      companyId: 'company-tax-test',
      name: 'Admin User',
      role: 'ADMIN',
      permissions: ['*'],
    };

    // 3. Testa rejeição para ano não homologado no preset oficial SP (Opção A)
    const invalidYearRes = await fetch(`${baseUrl}/api/vehicle-tax-calendar/preset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uf: 'SP', referenceYear: 2024 }),
    });
    assert.equal(invalidYearRes.status, 400, 'Preset SP deve rejeitar ano não homologado com 400');

    // 4. Testa aplicação do Preset Oficial SP para 2026 e 2027 (10 dígitos x 7 vencimentos = 70) e invariantes do JSON
    assertOfficialSpScheduleInvariants();

    const presetResult = await VehicleTaxCalendarAuthority.applyOfficialSpPreset('company-tax-test', 'admin-user-id', 2026);
    assert.equal(presetResult.appliedCount, 70);
    assert.ok(presetResult.source.includes('Sefaz-SP'));

    const preset2027Res = await fetch(`${baseUrl}/api/vehicle-tax-calendar/preset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uf: 'SP', referenceYear: 2027 }),
    });
    assert.equal(preset2027Res.status, 201, 'Preset SP 2027 deve ser aceito e aplicado com 201');
    const preset2027Body = await preset2027Res.json();
    assert.equal(preset2027Body.appliedCount, 70, 'Preset SP 2027 deve gerar 70 entradas (10 dígitos x 7 vencimentos)');
    assert.match(preset2027Body.source, /70\.960\/2026/, 'Resposta do preset 2027 deve citar o Decreto nº 70.960/2026');

    // Mock calendar entries for vehicle final 3
    for (let m = 1; m <= 5; m++) {
      mockCalendarEntries.push({
        id: `entry-${m}`,
        companyId: 'company-tax-test',
        uf: 'SP',
        referenceYear: 2026,
        plateLastDigit: 3,
        taxType: 'IPVA_PARCELADO',
        installment: m,
        dueDate: `2026-0${m + 1}-15`,
        notes: 'Sefaz-SP',
      });
    }

    // 5. Testa FinancialAuthorizationService barrando usuário inativo com 403
    currentActor = {
      userId: 'inactive-admin-id',
      companyId: 'company-tax-test',
      name: 'Inactive Admin',
      role: 'ADMIN',
      permissions: ['*'],
    };
    const inactiveUserRes = await fetch(`${baseUrl}/api/vehicle-tax-calendar/vehicle/veh-sp-123/generate-payables`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ referenceYear: 2026, taxType: 'IPVA_PARCELADO', totalAmount: 2500 }),
    });
    assert.equal(inactiveUserRes.status, 403, 'FinancialAuthorizationService deve barrar usuário inativo com 403');

    // Restaura ator ADMIN ativo
    currentActor = {
      userId: 'admin-user-id',
      companyId: 'company-tax-test',
      name: 'Admin User',
      role: 'ADMIN',
      permissions: ['*'],
    };

    // 6. Testa geração de Contas a Pagar
    const generateParceladoRes = await fetch(`${baseUrl}/api/vehicle-tax-calendar/vehicle/veh-sp-123/generate-payables`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ referenceYear: 2026, taxType: 'IPVA_PARCELADO', totalAmount: 2500 }),
    });
    assert.equal(generateParceladoRes.status, 201);
    const genData = await generateParceladoRes.json();
    assert.equal(genData.items.length, 5, 'Deve gerar exatamente 5 parcelas de IPVA');
    assert.equal(genData.items[0].originalAmount, '500.00');
    assert.equal(genData.items[0].originType, 'TAX_IPVA');

    // 7. Testa trava de duplicação 409 Conflict para títulos ativos
    const duplicatePayablesRes = await fetch(`${baseUrl}/api/vehicle-tax-calendar/vehicle/veh-sp-123/generate-payables`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ referenceYear: 2026, taxType: 'IPVA_PARCELADO', totalAmount: 2500 }),
    });
    assert.equal(duplicatePayablesRes.status, 409, 'Deve travar com 409 Conflict ao tentar gerar IPVA repetido no mesmo ano');

    // 8. Testa regeração após cancelamento (cancela os 5 títulos e regera com sucesso 201)
    mockAccountPayables.forEach((p) => {
      p.cancelledAt = new Date().toISOString();
      p.status = 'CANCELLED';
    });

    const regenerateRes = await fetch(`${baseUrl}/api/vehicle-tax-calendar/vehicle/veh-sp-123/generate-payables`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ referenceYear: 2026, taxType: 'IPVA_PARCELADO', totalAmount: 2500 }),
    });
    assert.equal(regenerateRes.status, 201, 'Deve permitir regerar títulos após cancelamento sem colisão de chave');

    console.log('vehicleTaxCalendarPresetAndPayablesRegression: PASS');
  } finally {
    (UnitOfWork as any).run = originalRun;
    server.close();
  }
}

async function testRealPgliteOriginAndAutoIdempotency(): Promise<void> {
  process.env.ALLOW_EPHEMERAL_PGLITE = 'true';
  const { db } = await import('../../db/index.js');

  const pgliteClient = (db as any).$client;
  assert.ok(pgliteClient && typeof pgliteClient.exec === 'function', 'PGlite client deve estar ativo');
  for (const file of readdirSync('drizzle').filter((name) => name.endsWith('.sql')).sort()) {
    try {
      await pgliteClient.exec(readFileSync(`drizzle/${file}`, 'utf8'));
    } catch {
      // Migration ja aplicada no PGlite
    }
  }

  const co = 'ph078-pglite-co';
  const admin = { userId: 'ph078-admin', companyId: co, name: 'PH078 Admin', role: 'ADMIN', permissions: ['*'] as string[] };
  const veh3 = 'ph078-veh-3';
  const veh6 = 'ph078-veh-6';

  await db.execute(sql`DELETE FROM account_payables WHERE company_id = ${co}`);
  await db.execute(sql`DELETE FROM vehicle_tax_calendar WHERE company_id = ${co}`);
  await db.execute(sql`DELETE FROM tenant_operational_configs WHERE company_id = ${co}`);
  await db.execute(sql`DELETE FROM financial_categories WHERE company_id = ${co}`);
  await db.execute(sql`DELETE FROM vehicles WHERE company_id = ${co}`);
  await db.execute(sql`DELETE FROM users WHERE company_id = ${co}`);
  await db.execute(sql`DELETE FROM companies WHERE id = ${co}`);

  await db.execute(sql`INSERT INTO companies (id, name, status, created_at, updated_at) VALUES (${co}, 'PH078 PGlite Co', 'ACTIVE', NOW(), NOW())`);
  await db.execute(sql`INSERT INTO users (id, company_id, name, email, role, active, permissions, created_at, updated_at) VALUES (${admin.userId}, ${co}, ${admin.name}, 'ph078@test.local', 'ADMIN', true, ARRAY['*'], NOW(), NOW())`);
  await db.execute(sql`
    INSERT INTO vehicles (id, company_id, plate, renavam, current_value, acquisition_value, registration_state, status, current_km, is_archived, created_at, updated_at)
    VALUES
      (${veh3}, ${co}, 'PHZ1D23', 'PH078-REN-3', 50000, 50000, 'SP', 'AVAILABLE', 1000, false, NOW(), NOW()),
      (${veh6}, ${co}, 'PHZ4G56', 'PH078-REN-6', 40000, 40000, 'SP', 'AVAILABLE', 2000, false, NOW(), NOW())
  `);

  // PASSO 1 + 5(a): linha MANUAL nao pode gerar titulo automaticamente sem confirmacao
  const manualEntry = await VehicleTaxCalendarAuthority.upsert(co, admin.userId, {
    uf: 'SP',
    referenceYear: 2027,
    plateLastDigit: 3,
    taxType: 'IPVA_COTA_UNICA',
    dueDate: '2027-01-13',
    notes: 'Digitado manualmente para teste',
  });
  assert.equal(manualEntry.source, 'MANUAL', 'Upsert manual deve gravar source=MANUAL');

  const manualAutoAttempt = await VehicleTaxCalendarAuthority.autoGenerateOfficialTaxPayablesForYear(co, admin, {
    uf: 'SP',
    referenceYear: 2027,
  });
  assert.equal(manualAutoAttempt.generatedPayablesCount, 0, 'data digitada a mao nao gera titulo sem confirmacao');
  assert.equal(manualAutoAttempt.skippedManualCount, 1, 'linha MANUAL deve ser ignorada na geracao automatica');

  const payablesBeforePreset = await db.execute(sql`SELECT COUNT(*)::int AS cnt FROM account_payables WHERE company_id = ${co}`);
  assert.equal(Number((payablesBeforePreset as any).rows?.[0]?.cnt ?? 0), 0, 'zero titulos antes do preset oficial');

  // PASSO 2: preset oficial aplica source=OFFICIAL_PRESET e gera automaticamente quando habilitado
  const presetRun1 = await VehicleTaxCalendarAuthority.applyOfficialSpPreset(co, admin, 2027);
  assert.equal(presetRun1.appliedCount, 70);
  assert.equal(presetRun1.autoGenerateEnabled, true, 'chave do tenant deve ter default ligado (true)');
  assert.equal(presetRun1.generatedVehiclesCount, 2, 'preset oficial deve gerar titulos para os 2 veiculos elegiveis');
  assert.equal(presetRun1.generatedPayablesCount, 2);

  const scheduleVeh3 = await VehicleTaxCalendarAuthority.forVehicle(co, {
    plate: 'PHZ1D23',
    uf: 'SP',
    referenceYear: 2027,
    vehicleId: veh3,
  });
  assert.equal(scheduleVeh3.generatedPayablesCount, 1, 'forVehicle deve informar que ja virou titulo no contas a pagar');
  assert.equal(scheduleVeh3.generatedPayablesTotal, 2000, '4% de 50000 = 2000');
  assert.ok(scheduleVeh3.entries.every((e) => e.source === 'OFFICIAL_PRESET'), 'preset deve atualizar origem para OFFICIAL_PRESET');

  // PASSO 3 + 5(b): reaplicar o preset uma segunda vez soma ZERO novos titulos (idempotencia)
  const presetRun2 = await VehicleTaxCalendarAuthority.applyOfficialSpPreset(co, admin, 2027);
  assert.equal(presetRun2.generatedPayablesCount, 0, 'segunda aplicacao do preset deve somar zero titulos');
  assert.equal(presetRun2.skippedExistingCount, 2, 'segunda aplicacao deve acusar 2 veiculos ja gerados');

  const payablesAfterRun2 = await db.execute(sql`SELECT COUNT(*)::int AS cnt FROM account_payables WHERE company_id = ${co} AND origin_type = 'TAX_IPVA'`);
  assert.equal(Number((payablesAfterRun2 as any).rows?.[0]?.cnt ?? 0), 2, 'contagem total de account_payables permanece 2 apos segunda aplicacao');

  // PASSO 4: chave por empresa desligada impede geracao automatica mesmo no preset oficial
  await VehicleTaxCalendarAuthority.updateAutoGenerateSetting(co, admin, false);
  const settingCheck = await VehicleTaxCalendarAuthority.getAutoGenerateSetting(co);
  assert.equal(settingCheck.autoGenerateOfficialTaxPayables, false);

  const preset2026Disabled = await VehicleTaxCalendarAuthority.applyOfficialSpPreset(co, admin, 2026);
  assert.equal(preset2026Disabled.autoGenerateEnabled, false);
  assert.equal(preset2026Disabled.generatedPayablesCount, 0, 'chave desligada nao gera titulos automaticamente');

  // Confirmacao manual explicita em calendario MANUAL funciona pelo mesmo caminho canonico
  await VehicleTaxCalendarAuthority.upsert(co, admin.userId, {
    uf: 'SP',
    referenceYear: 2026,
    plateLastDigit: 3,
    taxType: 'IPVA_COTA_UNICA',
    dueDate: '2026-01-14',
    notes: 'Confirmado manualmente',
  });
  const manualConfirmed = await VehicleTaxCalendarAuthority.generatePayablesForVehicle(co, admin, {
    vehicleId: veh3,
    referenceYear: 2026,
    taxType: 'IPVA_COTA_UNICA',
    totalAmount: 1850,
  });
  assert.equal(manualConfirmed.items.length, 1, 'confirmacao manual explicita em entrada MANUAL gera 1 titulo');

  console.log('PH-078 PGlite origin, tenant toggle, and idempotency regression: PASS');
}

testPresetAndPayables()
  .then(() => testRealPgliteOriginAndAutoIdempotency())
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
