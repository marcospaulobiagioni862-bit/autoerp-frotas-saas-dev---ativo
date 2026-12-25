import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../../db/schema';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const filename = path.resolve('src/server/vehicleDetailsAuthority.ts');
const mod = new Module(filename);
mod.filename = filename;
mod.paths = Module._nodeModulePaths(path.dirname(filename));

let mockVehicle: any = null;
let mockDriver: any = null;
let mockContracts: any[] = [];
let mockWorkOrders: any[] = [];
let mockSuppliers: any[] = [];
let mockOilChanges: any[] = [];
let mockTires: any[] = [];
let mockTickets: any[] = [];
let mockDocuments: any[] = [];
let mockInsurances: any[] = [];
let mockTrackers: any[] = [];
let mockKm: any[] = [];
let mockOwnershipHistory: any[] = [];
let rawExecuteResults: Record<string, any> = {};

let activeRawTxOverride: any = null;

const mockContext: any = {
  getRawTransaction: () => activeRawTxOverride ?? ({
    execute: async (query: any) => {
      const sqlStr = typeof query === 'string' ? query : JSON.stringify(query);
      if (sqlStr.includes('account_receivables')) {
        return { rows: [{ total: '1500.50' }] };
      }
      if (sqlStr.includes('account_payables') && sqlStr.includes('SUM(')) {
        return { rows: [{ total: '450.25' }] };
      }
      if (sqlStr.includes('FROM contracts')) {
        return { rows: mockContracts };
      }
      if (sqlStr.includes('FROM vehicle_inspections') && sqlStr.includes('COUNT(')) {
        return { rows: [{ count: 2 }] };
      }
      if (sqlStr.includes('FROM vehicle_inspections')) {
        return { rows: [{ id: 'insp-1', inspection_type: 'CHECK_IN', inspection_date: '2026-10-01', km: 25000, result: 'APPROVED', inspector_name: 'Carlos' }] };
      }
      if (sqlStr.includes('FROM file_attachments')) {
        return { rows: [{ count: 5 }] };
      }
      return { rows: [] };
    },
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
          orderBy: () => ({
            limit: async () => [
              {
                id: 'audit-1',
                companyId: 'company-test',
                entityType: 'Vehicle',
                entityId: 'vehicle-1',
                action: 'UPDATE',
                changes: JSON.stringify({ previousState: { status: 'AVAILABLE' }, newState: { status: 'RENTED' }, userName: 'Operador' }),
                userId: 'user-1',
                timestamp: new Date('2026-10-05T10:00:00Z'),
              },
            ],
          }),
        }),
      }),
    }),
  }),
  getVehicleRepo: () => ({
    findByIdForCompany: async (companyId: string, id: string) => {
      if (id === mockVehicle?.id) return mockVehicle;
      return null;
    },
    getOwnershipHistoryForVehicle: async () => mockOwnershipHistory,
  }),
  getDriverRepo: () => ({
    findByIdForCompany: async (companyId: string, id: string) => {
      if (id === mockDriver?.id) return mockDriver;
      return null;
    },
  }),
  getWorkOrderRepo: () => ({
    findAllByCompany: async () => mockWorkOrders,
  }),
  getSupplierRepo: () => ({
    findAllByCompany: async () => mockSuppliers,
  }),
  getOilChangeRepo: () => ({
    findAllByCompany: async () => mockOilChanges,
  }),
  getTireRepo: () => ({
    findAllByCompany: async () => mockTires,
  }),
  getTrafficTicketRepo: () => ({
    findAllByCompany: async () => mockTickets,
  }),
  getDocumentRepo: () => ({
    findAllByCompany: async () => mockDocuments,
  }),
  getInsuranceRepo: () => ({
    findAllByCompany: async () => mockInsurances,
  }),
  getTrackerRepo: () => ({
    findAllByCompany: async () => mockTrackers,
  }),
  getKmRecordRepo: () => ({
    findByVehicleIdForCompany: async () => mockKm,
  }),
};

const original = mod.require.bind(mod);
mod.require = (id: string) => {
  if (id === '../db/uow') {
    return {
      UnitOfWork: {
        run: async (company: string, fn: Function) => {
          assert.equal(company, 'company-test');
          return await fn(mockContext);
        },
      },
    };
  }
  return original(id);
};

mod._compile(
  ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText,
  filename
);

const { getVehicleDetailsSummary, VehicleDetailsNotFoundError } = mod.exports;

// Setup fixtures
mockVehicle = {
  id: 'vehicle-1',
  companyId: 'company-test',
  plate: 'BRA2E19',
  brand: 'FIAT',
  model: 'ARGO',
  version: 'TREKKING 1.3',
  status: 'RENTED',
  currentKm: 32000,
  nextMaintenanceKm: 30000,
  rentalValueBase: 700,
  currentDriverId: 'driver-1',
  currentContractId: 'contract-1',
  crlvExerciseYear: 2025,
};

mockDriver = {
  id: 'driver-1',
  fullName: 'Marcos Silva',
  cpf: '12345678901',
  cnh: '987654321',
  cnhCategory: 'B',
};

mockContracts = [
  {
    id: 'contract-1',
    company_id: 'company-test',
    contract_number: 'CTR-001',
    driver_id: 'driver-1',
    vehicle_id: 'vehicle-1',
    start_date: '2026-09-01',
    status: 'ACTIVE',
    rental_amount: 700,
    security_deposit_amount: 1500,
  },
];

mockSuppliers = [
  { id: 'supp-1', tradeName: 'Oficina Central', name: 'Oficina Central' },
];

mockWorkOrders = [
  {
    id: 'wo-1',
    companyId: 'company-test',
    vehicleId: 'vehicle-1',
    supplierId: 'supp-1',
    number: 'OS-100',
    description: 'Revisão geral',
    subtotalParts: 200,
    subtotalLabor: 150,
    subtotalServices: 0,
    total: 350,
    status: 'COMPLETED',
    serviceDate: '2026-09-20',
    parts: [],
    services: [],
    laborItems: [],
  },
];

mockOilChanges = [
  {
    id: 'oil-1',
    companyId: 'company-test',
    vehicleId: 'vehicle-1',
    supplierId: 'supp-1',
    km: 20000,
    oilBrand: 'Mobil',
    oilType: '5W30',
    filterChanged: true,
    date: '2026-08-10',
  },
];

mockTires = [
  {
    id: 'tire-1',
    companyId: 'company-test',
    vehicleId: 'vehicle-1',
    position: 'DIANTEIRO_ESQUERDO',
    brand: 'Pirelli',
    model: 'Cinturato',
    cost: 400,
    installationDate: '2026-07-01',
  },
];

mockTickets = [
  {
    id: 'ticket-1',
    autoNumber: 'AUT-999',
    infractionDate: '2026-09-15',
    originalAmount: 195.23,
    responsibility: 'DRIVER',
    driverIndicatedAt: null,
    status: 'PENDING_IDENTIFICATION',
  },
];

mockDocuments = [
  { id: 'doc-1', documentType: 'CRLV', status: 'ACTIVE' },
];

mockInsurances = [
  { id: 'ins-1', insuranceCompany: 'Porto Seguro', status: 'ACTIVE', endDate: '2026-12-31' },
];

mockTrackers = [
  { id: 'tr-1', equipmentModel: 'Suntech ST310U', imei: '123456789012345' },
];

// Consecutive duplicate readings: 30000, 30000 (duplicate), 32000
mockKm = [
  { id: 'km-1', kmValue: 30000, recordDate: '2026-09-01' },
  { id: 'km-2', kmValue: 30000, recordDate: '2026-09-02' },
  { id: 'km-3', kmValue: 32000, recordDate: '2026-09-15' },
];

mockOwnershipHistory = [
  { id: 'own-1', ownerName: 'MoveFlex Locadora', ownerType: 'COMPANY', effectiveFrom: '2025-01-01' },
];

// Test execution
const summary = await getVehicleDetailsSummary('company-test', 'vehicle-1', { now: new Date('2026-12-25T15:00:00Z') });

// 1. Vehicle assertions
assert.equal(summary.vehicle.id, 'vehicle-1');
assert.equal(summary.vehicle.plate, 'BRA2E19');

// 2. Driver & Active Contract assertions
assert.equal(summary.driver?.name, 'Marcos Silva');
assert.equal(summary.activeContract?.contractNumber, 'CTR-001');
assert.equal(summary.activeContract?.recurringValue, 700);

// 3. Maintenances assertions (work orders, oil changes, tires merged with supplier resolution)
assert.equal(summary.maintenances.length, 3);
const wo = summary.maintenances.find((m: any) => m.type === 'WORK_ORDER');
assert.ok(wo);
assert.equal(wo.supplierName, 'Oficina Central');
assert.equal(wo.workOrderNumber, 'OS-100');

const oil = summary.maintenances.find((m: any) => m.type === 'OIL_CHANGE');
assert.ok(oil);
assert.equal(oil.supplierName, 'Oficina Central');

const tire = summary.maintenances.find((m: any) => m.type === 'TIRE');
assert.ok(tire);

// 4. Traffic ticket assertions
assert.equal(summary.trafficTickets.length, 1);
assert.equal(summary.trafficTickets[0].noticeNumber, 'AUT-999');
assert.equal(summary.trafficTickets[0].amount, 195.23);

// 5. KM duplicate suppression assertion
assert.equal(summary.kmRecords.length, 2, 'consecutive duplicate KM reading must be filtered');
assert.equal(summary.kmRecords[0].kmValue, 30000);
assert.equal(summary.kmRecords[1].kmValue, 32000);

// 6. Financial summary assertions (SQL aggregate directly mapped)
assert.equal(summary.financialSummary.totalRevenue, 1500.50);
assert.equal(summary.financialSummary.totalExpenses, 450.25);
assert.equal(summary.financialSummary.netProfit, 1500.50 - 450.25);

// 7. Inspections summary & files assertions
assert.equal(summary.inspectionsSummary?.total, 2);
assert.equal(summary.inspectionsSummary?.latest?.result, 'APPROVED');
assert.equal(summary.filesCount, 5);

// 8. Compliance alerts assertions
assert.equal(summary.complianceAlerts?.isMaintenanceOverdue, true, '32000 >= 30000 must trigger maintenance overdue');
assert.equal(summary.complianceAlerts?.isInsuranceExpired, false, 'active insurance until Dec 2026 must be valid');
assert.equal(summary.complianceAlerts?.hasPendingTickets, true, 'unindicated driver ticket must trigger alert');

// 9. NotFound error assertion
await assert.rejects(
  async () => getVehicleDetailsSummary('company-test', 'unknown-vehicle'),
  VehicleDetailsNotFoundError
);

// 10. Real PGlite SQL integration for isTaxDueSoonOrOverdue + civil timezone boundary (PH-078)
const pglite = new PGlite();
const taxCalendarSql = readFileSync(path.resolve('drizzle/0093_vehicle_tax_calendar.sql'), 'utf8');
await pglite.exec(taxCalendarSql);
await pglite.exec(`
  CREATE TABLE IF NOT EXISTS tenant_operational_configs (
    company_id text PRIMARY KEY,
    timezone text NOT NULL DEFAULT 'America/Sao_Paulo',
    currency text NOT NULL DEFAULT 'BRL',
    max_vehicles_limit integer NOT NULL DEFAULT 500,
    max_drivers_limit integer NOT NULL DEFAULT 1000,
    document_red_days integer NOT NULL DEFAULT 7,
    document_yellow_days integer NOT NULL DEFAULT 15,
    logo_url text,
    updated_at timestamp NOT NULL DEFAULT now(),
    updated_by text NOT NULL
  );
  CREATE TABLE IF NOT EXISTS contracts (
    id text PRIMARY KEY,
    company_id text NOT NULL,
    contract_number text,
    driver_id text NOT NULL,
    vehicle_id text NOT NULL,
    start_date text,
    end_date text,
    status text NOT NULL,
    rental_amount numeric NOT NULL DEFAULT 0,
    billing_periodicity text,
    billing_due_day_of_week integer,
    billing_due_day_of_month integer,
    security_deposit_amount numeric NOT NULL DEFAULT 0,
    security_deposit_id text,
    franchise_km integer,
    excess_km_rate numeric,
    payment_method_id text,
    template_id text,
    generated_pdf_url text,
    signed_contract_url text,
    signature_required boolean NOT NULL DEFAULT false,
    notes text,
    is_archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS contract_artifacts (
    id text PRIMARY KEY,
    company_id text NOT NULL,
    contract_id text NOT NULL,
    artifact_type text NOT NULL,
    is_current boolean NOT NULL DEFAULT true,
    is_archived boolean NOT NULL DEFAULT false
  );
  CREATE TABLE IF NOT EXISTS account_receivables (
    id text PRIMARY KEY,
    company_id text NOT NULL,
    vehicle_id text,
    status text NOT NULL,
    paid_amount numeric NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS account_payables (
    id text PRIMARY KEY,
    company_id text NOT NULL,
    origin_type text NOT NULL,
    origin_id text NOT NULL,
    vehicle_id text,
    due_date timestamp NOT NULL,
    status text NOT NULL,
    paid_amount numeric NOT NULL DEFAULT 0,
    balance_amount numeric NOT NULL DEFAULT 0,
    cancelled_at timestamp
  );
  CREATE TABLE IF NOT EXISTS vehicle_inspections (
    id text PRIMARY KEY,
    company_id text NOT NULL,
    vehicle_id text NOT NULL,
    inspection_type text NOT NULL,
    inspection_date text NOT NULL,
    km integer NOT NULL,
    result text NOT NULL,
    inspector_name text,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS file_attachments (
    id text PRIMARY KEY,
    company_id text NOT NULL,
    entity_type text NOT NULL,
    entity_id text NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit_logs (
    id text PRIMARY KEY,
    company_id text NOT NULL,
    entity_type text NOT NULL,
    entity_id text NOT NULL,
    action text NOT NULL,
    changes text,
    user_id text NOT NULL,
    correlation_id text,
    ip_address text,
    timestamp timestamptz NOT NULL DEFAULT now()
  );
`);

await pglite.query(
  `INSERT INTO tenant_operational_configs (company_id, timezone, updated_by) VALUES ($1, $2, $3)`,
  ['company-test', 'America/Sao_Paulo', 'tester']
);

const officialSp = JSON.parse(readFileSync(path.resolve('src/server/data/officialSpTaxCalendar.json'), 'utf8'));
const schedule2027 = officialSp['2027'];
await pglite.query(
  `INSERT INTO vehicle_tax_calendar (id, company_id, uf, reference_year, plate_last_digit, tax_type, installment, due_date, created_by)
   VALUES ($1, $2, 'SP', 2027, 9, 'IPVA_COTA_UNICA', 1, $3, 'tester'),
          ($4, $2, 'SP', 2027, 9, 'LICENCIAMENTO', 1, $5, 'tester'),
          ($6, $2, 'SP', 2027, 1, 'IPVA_COTA_UNICA', 1, '2027-01-31', 'tester')`,
  [
    'cal-2027-9-ipva',
    'company-test',
    schedule2027.ipva['9'].cotaUnica,
    'cal-2027-9-lic',
    schedule2027.licenciamento['9'],
    'cal-2027-1-boundary',
  ]
);

activeRawTxOverride = drizzle(pglite, { schema });
try {
  // 10a. Alert ON: IPVA 2027 (2027-01-21) within 30 days on 2027-01-05, CRLV still 2026, no payables generated
  mockVehicle.registrationState = 'SP';
  mockVehicle.plate = 'BRA2E19'; // final 9
  mockVehicle.crlvExerciseYear = 2026;
  let taxSummary = await getVehicleDetailsSummary('company-test', 'vehicle-1', { now: new Date('2027-01-05T15:00:00Z') });
  assert.equal(taxSummary.complianceAlerts?.isTaxDueSoonOrOverdue, true, 'isTaxDueSoonOrOverdue must be TRUE when IPVA is due in 16 days and not paid');

  // 10b. Alert OFF: IPVA payable generated and PAID; Licenciamento (2027-11-30) is > 30 days away in Feb
  await pglite.query(
    `INSERT INTO account_payables (id, company_id, origin_type, origin_id, vehicle_id, due_date, status, paid_amount, balance_amount)
     VALUES ('ap-ipva-2027', 'company-test', 'TAX_IPVA', 'tax-ipva-vehicle-1-2027', 'vehicle-1', '2027-01-21T00:00:00.000Z', 'PAID', 1800, 0)`
  );
  taxSummary = await getVehicleDetailsSummary('company-test', 'vehicle-1', { now: new Date('2027-02-15T15:00:00Z') });
  assert.equal(taxSummary.complianceAlerts?.isTaxDueSoonOrOverdue, false, 'isTaxDueSoonOrOverdue must turn OFF after IPVA is PAID while Licenciamento is > 30 days away');

  // 10c. Alert ON: unpaid IPVA installment due within 30 days
  await pglite.query(
    `UPDATE account_payables SET status = 'PENDING', paid_amount = 0, balance_amount = 450, due_date = '2027-02-22T00:00:00.000Z' WHERE id = 'ap-ipva-2027'`
  );
  taxSummary = await getVehicleDetailsSummary('company-test', 'vehicle-1', { now: new Date('2027-02-15T15:00:00Z') });
  assert.equal(taxSummary.complianceAlerts?.isTaxDueSoonOrOverdue, true, 'isTaxDueSoonOrOverdue must be TRUE when unpaid TAX_IPVA installment is due in 7 days');

  // 10d. Alert ON -> OFF via CRLV exercise year when Licenciamento (2027-11-30) enters 30-day window
  await pglite.query(
    `UPDATE account_payables SET status = 'PAID', paid_amount = 450, balance_amount = 0 WHERE id = 'ap-ipva-2027'`
  );
  taxSummary = await getVehicleDetailsSummary('company-test', 'vehicle-1', { now: new Date('2027-11-10T15:00:00Z') });
  assert.equal(taxSummary.complianceAlerts?.isTaxDueSoonOrOverdue, true, 'isTaxDueSoonOrOverdue must be TRUE 20 days before Licenciamento when CRLV is outdated');

  mockVehicle.crlvExerciseYear = 2027;
  taxSummary = await getVehicleDetailsSummary('company-test', 'vehicle-1', { now: new Date('2027-11-10T15:00:00Z') });
  assert.equal(taxSummary.complianceAlerts?.isTaxDueSoonOrOverdue, false, 'isTaxDueSoonOrOverdue must turn OFF once CRLV 2027 is issued');

  // 10e. Civil date timezone boundary: 2026-12-31T22:30:00-03:00 (already 2027-01-01T01:30:00Z in UTC, still 2026-12-31 in America/Sao_Paulo)
  await pglite.query(`DELETE FROM account_payables WHERE id = 'ap-ipva-2027'`);
  mockVehicle.plate = 'ABC1D21'; // final 1 (due_date 2027-01-31 in test fixture)
  mockVehicle.crlvExerciseYear = 2026;
  const brtDec31Night = new Date('2026-12-31T22:30:00-03:00');
  taxSummary = await getVehicleDetailsSummary('company-test', 'vehicle-1', { now: brtDec31Night });
  assert.equal(taxSummary.complianceAlerts?.isCrlvOutdated, false, 'At 22:30 BRT on Dec 31, civil year is still 2026 so CRLV 2026 is NOT outdated');
  assert.equal(taxSummary.complianceAlerts?.isTaxDueSoonOrOverdue, false, 'At 22:30 BRT on Dec 31, 2027-01-31 is 31 civil days away (> 30), NOT <= 30 as in UTC');

  const brtJan1Midnight = new Date('2027-01-01T00:30:00-03:00');
  taxSummary = await getVehicleDetailsSummary('company-test', 'vehicle-1', { now: brtJan1Midnight });
  assert.equal(taxSummary.complianceAlerts?.isCrlvOutdated, true, 'At 00:30 BRT on Jan 1, civil year is 2027 so CRLV 2026 is outdated');
  assert.equal(taxSummary.complianceAlerts?.isTaxDueSoonOrOverdue, true, 'At 00:30 BRT on Jan 1, 2027-01-31 is 30 civil days away');
} finally {
  activeRawTxOverride = null;
}

console.log('vehicleDetailsAuthorityTestRunner: PASS (All aggregate fields, invariants and error cases verified)');
