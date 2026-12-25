import { strict as assert } from 'node:assert';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import express, { type NextFunction, type Request, type Response as ExpressResponse } from 'express';
import React from 'react';
import TestRenderer from 'react-test-renderer';
import { sql } from 'drizzle-orm';

const { act } = TestRenderer;

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (node && typeof node === 'object') {
    const record = node as { children?: unknown };
    if (record.children) return collectText(record.children);
  }
  return '';
}

function findByPropId(node: any, targetId: string): any | null {
  if (!node || typeof node !== 'object') return null;
  if (node.props?.id === targetId) return node;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const hit = findByPropId(child, targetId);
      if (hit) return hit;
    }
  }
  return null;
}

function isoDaysFromToday(offsetDays: number): string {
  const now = new Date();
  const target = new Date(now.getTime() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
}

console.log('--- PH-060: Central de Documentos com as 3 Óticas — Regression Suite ---');

// 1. Component & Integration Wiring Checks
console.log('1. Verifying source components and UI integration...');

const docCenterCode = readFileSync(new URL('../DocumentCenter.tsx', import.meta.url), 'utf8');
const modalWrapperCode = readFileSync(new URL('../DocumentCenterModal.tsx', import.meta.url), 'utf8');
const vehicleModalCode = readFileSync(new URL('../../fleet/VehicleDetailsModal.tsx', import.meta.url), 'utf8');
const driverModalCode = readFileSync(new URL('../../drivers/DriverDetailsModal.tsx', import.meta.url), 'utf8');
const contractModalCode = readFileSync(new URL('../../contracts/ContractDetailsModal.tsx', import.meta.url), 'utf8');

assert.match(docCenterCode, /'ALL'\s*\|\s*'VEHICLE'\s*\|\s*'DRIVER'\s*\|\s*'CONTRACT'/, 'DocumentCenter must define all 4 perspectives');
assert.match(docCenterCode, /tab-perspective-vehicle/, 'DocumentCenter must have vehicle perspective tab');
assert.match(docCenterCode, /tab-perspective-driver/, 'DocumentCenter must have driver perspective tab');
assert.match(docCenterCode, /tab-perspective-contract/, 'DocumentCenter must have contract perspective tab');
assert.match(docCenterCode, /VEHICLE_DOCUMENT_FOLDERS/, 'DocumentCenter must use canonical VEHICLE_DOCUMENT_FOLDERS');
assert.match(docCenterCode, /groupAttachmentsIntoVehicleFolders/, 'DocumentCenter must group files using groupAttachmentsIntoVehicleFolders');
assert.match(docCenterCode, /id="crlv-missing-alert"/, 'DocumentCenter must expose crlv-missing-alert');
assert.match(docCenterCode, /CRLV Faltante:/, 'CRLV alert text must explicitly warn CRLV Faltante');
assert.match(docCenterCode, /id="cnh-missing-alert"/, 'DocumentCenter must expose cnh-missing-alert');
assert.match(docCenterCode, /id="document-expiration-summary"/, 'DocumentCenter must expose expiration summary');
assert.match(docCenterCode, /AttachmentClient\.listPaged/, 'DocumentCenter must consume AttachmentClient.listPaged');
assert.doesNotMatch(docCenterCode, /perspectiveFilteredAttachments\.slice/, 'DocumentCenter must NOT slice arrays in memory');
assert.match(docCenterCode, /id="document-center-pagination"/, 'DocumentCenter must render pagination controls');
assert.match(docCenterCode, /pageSize\s*=\s*10/, 'DocumentCenter must paginate with pageSize 10');
assert.match(modalWrapperCode, /export\s+const\s+DocumentCenterModal/, 'DocumentCenterModal must be exported');
assert.match(vehicleModalCode, /id="btn-open-doc-center-vehicle"/, 'VehicleDetailsModal must have button for Central de Documentos');
assert.match(vehicleModalCode, /<DocumentCenterModal[\s\S]*?perspective="VEHICLE"/, 'VehicleDetailsModal must render DocumentCenterModal in VEHICLE perspective');
assert.match(driverModalCode, /id="btn-open-doc-center-driver"/, 'DriverDetailsModal must have button for Central de Documentos');
assert.match(driverModalCode, /<DocumentCenterModal[\s\S]*?perspective="DRIVER"/, 'DriverDetailsModal must render DocumentCenterModal in DRIVER perspective');
assert.match(contractModalCode, /id="btn-open-doc-center-contract"/, 'ContractDetailsModal must have button for Central de Documentos');
assert.match(contractModalCode, /<DocumentCenterModal[\s\S]*?perspective="CONTRACT"/, 'ContractDetailsModal must render DocumentCenterModal in CONTRACT perspective');

console.log('✓ All static and integration assertions passed.');

// 2. Setup PGlite com migrations REAIS de drizzle/*.sql (Regra 3.2(g))
process.env.ALLOW_EPHEMERAL_PGLITE = 'true';
const { db } = await import('../../../db/index.js');
const { PostgresContractRepository } = await import('../../../db/repositories/postgresContractRepository.js');
const { PostgresAttachmentRepository } = await import('../../../db/repositories/postgresAttachmentRepository.js');
const {
  assertRetentionPrefixScope,
  ForbiddenProductionRetentionError,
  ServerAttachmentStorage,
  AttachmentStorageValidationError,
} = await import('../../../server/attachmentStorage.js');
const { registerAttachmentRoutes } = await import('../../../server/attachmentRoutes.js');

const pgliteClient = (db as any).$client;
assert.ok(pgliteClient && typeof pgliteClient.exec === 'function', 'PGlite client deve estar ativo');
for (const file of readdirSync('drizzle').filter((name) => name.endsWith('.sql')).sort()) {
  try {
    await pgliteClient.exec(readFileSync(`drizzle/${file}`, 'utf8'));
  } catch {
    // Migration ja aplicada no PGlite
  }
}

const testCompanyId = 'comp-ph060-real-test';
const testUserId = 'user-ph060-admin';
const testVehicleId = 'veh-ph060-real-01';
const testDriverId = 'drv-ph060-real-01';
const activeContractId = 'ctr-ph060-real-active';
const finishedContractId = 'ctr-ph060-real-finished';

await db.execute(sql`DELETE FROM file_attachments WHERE company_id = ${testCompanyId}`);
await db.execute(sql`DELETE FROM contracts WHERE company_id = ${testCompanyId}`);
await db.execute(sql`DELETE FROM drivers WHERE company_id = ${testCompanyId}`);
await db.execute(sql`DELETE FROM vehicles WHERE company_id = ${testCompanyId}`);
await db.execute(sql`DELETE FROM users WHERE company_id = ${testCompanyId}`);
await db.execute(sql`DELETE FROM companies WHERE id = ${testCompanyId}`);

await db.execute(sql`
  INSERT INTO companies (id, name, status, created_at, updated_at)
  VALUES (${testCompanyId}, 'PH060 Real Co', 'ACTIVE', NOW(), NOW())
`);
await db.execute(sql`
  INSERT INTO users (id, company_id, name, email, role, active, permissions, created_at, updated_at)
  VALUES (${testUserId}, ${testCompanyId}, 'PH060 Admin', 'ph060@test.local', 'ADMIN', true, ARRAY['*'], NOW(), NOW())
`);
await db.execute(sql`
  INSERT INTO vehicles (id, company_id, plate, brand, model, year_fabrication, year_model, renavam, status, current_km, created_at, updated_at)
  VALUES (${testVehicleId}, ${testCompanyId}, 'PH060A1', 'Fiat', 'Mobi', 2023, 2024, 'PH060-RENAVAM-1', 'RENTED', 10000, NOW(), NOW())
`);
await db.execute(sql`
  INSERT INTO drivers (id, company_id, name, cpf, cnh, active, birth_date, phone, whatsapp, cnh_category, cnh_expiration, app_platforms, status, is_archived, created_at, updated_at)
  VALUES (${testDriverId}, ${testCompanyId}, 'Marcos Piloto PH060', '11122233344', 'PH060-CNH-1', true, '1990-01-01', '11999998888', '11999998888', 'B', '2030-01-01', ARRAY[]::text[], 'ACTIVE', false, NOW(), NOW())
`);
await db.execute(sql`
  INSERT INTO contracts (id, company_id, contract_number, driver_id, vehicle_id, start_date, end_date, status, rental_amount, billing_periodicity, signature_required, is_archived, created_at, updated_at)
  VALUES
    (${finishedContractId}, ${testCompanyId}, 'CTR-PH060-ANT', ${testDriverId}, ${testVehicleId}, '2026-01-01', '2026-06-30', 'FINISHED', 650, 'WEEKLY', false, false, NOW() - interval '60 days', NOW()),
    (${activeContractId}, ${testCompanyId}, 'CTR-PH060-ATV', ${testDriverId}, ${testVehicleId}, '2026-07-01', NULL, 'ACTIVE', 700, 'WEEKLY', false, false, NOW(), NOW())
`);

// 3. A PROVA QUE DECIDE O CARD: PostgresContractRepository real nas 3 oticas
console.log('2. Verifying Relational Graph ID Invariant via real PostgresContractRepository...');

const contractRepo = new PostgresContractRepository(db);
const companyContracts = await contractRepo.findAllByCompany(testCompanyId);
const vehiclePerspectiveContracts = companyContracts.filter((c) => c.vehicleId === testVehicleId);
const driverPerspectiveContracts = companyContracts.filter((c) => c.driverId === testDriverId);

const activeFromVehicle = await contractRepo.findActiveByVehicle(testCompanyId, testVehicleId);
const activeFromDriver = await contractRepo.findActiveByDriver(testCompanyId, testDriverId);
const activeFromContract = await contractRepo.findByIdForCompany(testCompanyId, activeContractId);

assert.equal(vehiclePerspectiveContracts.length, 2, 'Otica do veiculo deve listar contrato ATIVO e ENCERRADO');
assert.equal(driverPerspectiveContracts.length, 2, 'Otica do motorista deve listar contrato ATIVO e ENCERRADO');
assert.ok(vehiclePerspectiveContracts.some((c) => c.id === finishedContractId && c.status === 'FINISHED'), 'Contrato encerrado visivel no veiculo');
assert.ok(driverPerspectiveContracts.some((c) => c.id === finishedContractId && c.status === 'FINISHED'), 'Contrato encerrado visivel no motorista');

assert.ok(activeFromVehicle, 'Vehicle perspective must find active contract in DB');
assert.ok(activeFromDriver, 'Driver perspective must find active contract in DB');
assert.ok(activeFromContract, 'Contract perspective must find active contract in DB');

console.log('Active contract ID from Vehicle perspective (DB): ', activeFromVehicle.id);
console.log('Active contract ID from Driver perspective (DB):  ', activeFromDriver.id);
console.log('Active contract ID from Contract perspective (DB):', activeFromContract.id);

assert.equal(activeFromVehicle.id, activeFromDriver.id, 'Vehicle and Driver perspective DB contract IDs must match');
assert.equal(activeFromDriver.id, activeFromContract.id, 'Driver and Contract perspective DB contract IDs must match');
assert.equal(activeFromVehicle.id, activeContractId, 'DB contract ID must equal inserted canonical contract');
console.log('✓ Relational graph invariant confirmed against real PostgresContractRepository.');

// 4. Requisito (b): Sinalizacao de vencido, a vencer e valido no DocumentCenter + AttachmentList
console.log('3. Verifying expiration signaling (vencido vs a vencer vs valido) in UI...');

const { DocumentCenter, summarizeAttachmentExpirations } = await import('../DocumentCenter.js');
const { AuthContext } = await import('../../../hooks/useAuth.js');
const { AttachmentClient } = await import('../../../api/attachmentClient.js');
const { DocumentAiClient } = await import('../../../api/documentAiClient.js');
const { DocumentClient } = await import('../../../api/documentClient.js');
const { VehicleClient } = await import('../../../api/vehicleClient.js');
const { DriverClient } = await import('../../../api/driverClient.js');
const { ContractClient } = await import('../../../api/contractClient.js');
const { TrafficTicketClient } = await import('../../../api/trafficTicketClient.js');
const { MaintenanceClient } = await import('../../../api/maintenanceClient.js');
const { InsuranceClient } = await import('../../../api/insuranceClient.js');
const { TrackerClient } = await import('../../../api/trackerClient.js');

const expiredDate = isoDaysFromToday(-10);
const expiringSoonDate = isoDaysFromToday(5);
const validDate = isoDaysFromToday(90);

const expirationSampleAttachments: any[] = [
  {
    id: 'att-exp-1',
    companyId: testCompanyId,
    entityName: 'Vehicle',
    entityType: 'Vehicle',
    entityId: testVehicleId,
    documentType: 'CRLV',
    fileName: 'crlv_vencido.pdf',
    fileSize: 2048,
    mimeType: 'application/pdf',
    storageProvider: 'R2',
    storageKey: `${testCompanyId}/att-exp-1`,
    contentState: 'AVAILABLE',
    isArchived: false,
    expirationDate: expiredDate,
    createdAt: '2026-10-01T00:00:00.000Z',
  },
  {
    id: 'att-exp-2',
    companyId: testCompanyId,
    entityName: 'Driver',
    entityType: 'Driver',
    entityId: testDriverId,
    documentType: 'CNH',
    fileName: 'cnh_a_vencer.pdf',
    fileSize: 2048,
    mimeType: 'application/pdf',
    storageProvider: 'R2',
    storageKey: `${testCompanyId}/att-exp-2`,
    contentState: 'AVAILABLE',
    isArchived: false,
    expirationDate: expiringSoonDate,
    createdAt: '2026-10-02T00:00:00.000Z',
  },
  {
    id: 'att-exp-3',
    companyId: testCompanyId,
    entityName: 'Vehicle',
    entityType: 'Vehicle',
    entityId: testVehicleId,
    documentType: 'APOLICE_SEGURO',
    fileName: 'apolice_valida.pdf',
    fileSize: 2048,
    mimeType: 'application/pdf',
    storageProvider: 'R2',
    storageKey: `${testCompanyId}/att-exp-3`,
    contentState: 'AVAILABLE',
    isArchived: false,
    expirationDate: validDate,
    createdAt: '2026-10-03T00:00:00.000Z',
  },
];

const summaryCheck = summarizeAttachmentExpirations(expirationSampleAttachments);
assert.equal(summaryCheck.expiredCount, 1, 'summarizeAttachmentExpirations deve contar 1 vencido');
assert.equal(summaryCheck.expiringSoonCount, 1, 'summarizeAttachmentExpirations deve contar 1 a vencer');
assert.equal(summaryCheck.validCount, 1, 'summarizeAttachmentExpirations deve contar 1 valido');
assert.equal(summaryCheck.statusById['att-exp-1'], 'EXPIRED');
assert.equal(summaryCheck.statusById['att-exp-2'], 'EXPIRING_SOON');
assert.equal(summaryCheck.statusById['att-exp-3'], 'VALID');

const prevActEnv = (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
const prevWindow = (globalThis as Record<string, unknown>).window;
const prevAttachmentListPaged = AttachmentClient.listPaged;
const prevDocStatuses = DocumentAiClient.attachmentStatuses;
const prevAlertSettings = DocumentClient.alertSettings;
const prevVehicleList = VehicleClient.list;
const prevDriverList = DriverClient.list;
const prevContractList = ContractClient.list;
const prevTicketList = TrafficTicketClient.list;
const prevWorkOrderList = MaintenanceClient.listWorkOrders;
const prevInsuranceList = InsuranceClient.list;
const prevTrackerList = TrackerClient.list;

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as Record<string, unknown>).window = {
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  dispatchEvent: () => true,
};

AttachmentClient.listPaged = async () => ({
  items: expirationSampleAttachments,
  total: expirationSampleAttachments.length,
  limit: 10,
  offset: 0,
});
DocumentAiClient.attachmentStatuses = async () => [];
DocumentClient.alertSettings = async () => ({ redDays: 7, yellowDays: 15, timeZone: 'America/Sao_Paulo' } as any);
VehicleClient.list = async () => [
  { id: testVehicleId, companyId: testCompanyId, plate: 'PH060A1', brand: 'Fiat', model: 'Mobi', yearModel: 2024 } as any,
];
DriverClient.list = async () => [
  { id: testDriverId, companyId: testCompanyId, fullName: 'Marcos Piloto PH060', cpf: '11122233344' } as any,
];
ContractClient.list = async () => companyContracts;
TrafficTicketClient.list = async () => [];
MaintenanceClient.listWorkOrders = async () => [];
InsuranceClient.list = async () => [];
TrackerClient.list = async () => [];

let renderer: TestRenderer.ReactTestRenderer | null = null;
try {
  await act(async () => {
    renderer = TestRenderer.create(
      React.createElement(
        AuthContext.Provider,
        {
          value: {
            user: {
              userId: testUserId,
              companyId: testCompanyId,
              name: 'PH060 Admin',
              role: 'ADMIN',
              permissions: ['*'],
            },
            authMode: 'server-session',
            logout: async () => undefined,
            updateUserProfile: () => undefined,
          },
        },
        React.createElement(DocumentCenter, { initialPerspective: 'ALL' })
      )
    );
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 25));
  });

  const tree = renderer!.toJSON();
  const renderedText = collectText(tree);
  assert.ok(findByPropId(tree, 'document-expiration-summary'), 'DocumentCenter deve renderizar #document-expiration-summary');
  assert.match(renderedText, /Vencido\(s\):\s*1/, 'DocumentCenter deve sinalizar quantidade de documentos vencidos');
  assert.match(renderedText, /A vencer:\s*1/, 'DocumentCenter deve sinalizar quantidade de documentos a vencer');
  assert.match(renderedText, /Vencido · /, 'AttachmentList dentro do DocumentCenter deve exibir badge Vencido');
  assert.match(renderedText, /Vence em \d+d · /, 'AttachmentList dentro do DocumentCenter deve exibir badge Vence em Xd');
  assert.match(renderedText, /Válido · /, 'AttachmentList dentro do DocumentCenter deve exibir badge Válido');
  console.log('✓ Expiration signaling (Vencido / A vencer / Válido) verified in DocumentCenter + AttachmentList.');
} finally {
  if (renderer) {
    await act(async () => {
      renderer?.unmount();
    });
  }
  AttachmentClient.listPaged = prevAttachmentListPaged;
  DocumentAiClient.attachmentStatuses = prevDocStatuses;
  DocumentClient.alertSettings = prevAlertSettings;
  VehicleClient.list = prevVehicleList;
  DriverClient.list = prevDriverList;
  ContractClient.list = prevContractList;
  TrafficTicketClient.list = prevTicketList;
  MaintenanceClient.listWorkOrders = prevWorkOrderList;
  InsuranceClient.list = prevInsuranceList;
  TrackerClient.list = prevTrackerList;
  (globalThis as Record<string, unknown>).window = prevWindow;
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = prevActEnv;
}

// 5. Trava Obrigatoria de Storage usando rotina REAL de producao (src/server/attachmentStorage.ts)
console.log('4. Verifying Mandatory Storage Isolation Trava against production attachmentStorage...');

assertRetentionPrefixScope('staging-company-001/contracts/test.pdf');
assert.throws(
  () => assertRetentionPrefixScope('prod-company-001/crlv/real-customer.pdf'),
  ForbiddenProductionRetentionError,
  'assertRetentionPrefixScope must block prod-company-001/'
);
assert.throws(
  () => assertRetentionPrefixScope('prod/client-docs/test.pdf'),
  ForbiddenProductionRetentionError,
  'assertRetentionPrefixScope must block prod/'
);

const tempStorageDir = mkdtempSync(join(tmpdir(), 'ph060-storage-'));
const prevStorageDir = process.env.ATTACHMENT_STORAGE_DIR;
process.env.ATTACHMENT_STORAGE_DIR = tempStorageDir;
const realStorage = new ServerAttachmentStorage();

await assert.rejects(
  () => realStorage.remove('staging-company-001', 'prod-company-001/secret-doc'),
  AttachmentStorageValidationError,
  'ServerAttachmentStorage.remove must block cross-tenant prod-company-001 key'
);
console.log('✓ Real attachmentStorage retention lock and cross-tenant isolation passed.');

// 6. Requisito (c): Upload feito da otica do veiculo nasce vinculado ao veiculo + Requisito (d): Paginacao real
console.log('5. Verifying vehicle-linked upload via HTTP POST /api/attachments and real pagination...');

const app = express();
app.use((req: Request, _res: ExpressResponse, next: NextFunction) => {
  (req as Request & { principal?: any }).principal = {
    companyId: testCompanyId,
    userId: testUserId,
    name: 'PH060 Admin',
    role: 'ADMIN',
    permissions: ['*'],
  };
  next();
});
registerAttachmentRoutes(app, realStorage);

const server = createServer(app);
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
const port = typeof address === 'object' && address ? address.port : 0;
const baseUrl = `http://127.0.0.1:${port}`;

try {
  // 6.1 Upload de CRLV vinculado ao veiculo testVehicleId
  const pdfPayload = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'ascii');
  const uploadRes = await fetch(`${baseUrl}/api/attachments`, {
    method: 'POST',
    headers: {
      'content-type': 'application/pdf',
      'x-autoerp-entity-type': 'Vehicle',
      'x-autoerp-entity-id': testVehicleId,
      'x-autoerp-document-type': 'CRLV',
      'x-autoerp-file-name': 'crlv_upload_vinculado.pdf',
      'x-autoerp-expiration-date': validDate,
    },
    body: pdfPayload,
  });
  assert.equal(uploadRes.status, 201, 'Upload contextual na otica do veiculo deve retornar 201');
  const uploadBody = (await uploadRes.json()) as { item: { id: string; entityType: string; entityId: string; documentType: string } };
  assert.equal(uploadBody.item.entityType, 'Vehicle', 'Anexo criado deve nascer com entityType=Vehicle');
  assert.equal(uploadBody.item.entityId, testVehicleId, 'Anexo criado deve nascer vinculado ao testVehicleId');
  assert.equal(uploadBody.item.documentType, 'CRLV', 'Anexo criado deve preservar documentType=CRLV');

  const pagedForVehicle = await fetch(`${baseUrl}/api/attachments?entityType=Vehicle&entityId=${testVehicleId}&limit=10&offset=0`);
  assert.equal(pagedForVehicle.status, 200);
  const pagedForVehicleBody = (await pagedForVehicle.json()) as { items: Array<{ id: string; entityId: string }>; total: number };
  assert.ok(
    pagedForVehicleBody.items.some((it) => it.id === uploadBody.item.id && it.entityId === testVehicleId),
    'Anexo enviado deve aparecer na listagem paginada do veiculo'
  );
  console.log(`✓ Vehicle-linked upload verified (attachmentId=${uploadBody.item.id}, vehicleId=${testVehicleId}).`);

  // 6.2 Paginacao real com 45 registros usando PostgresAttachmentRepository sobre migrations reais
  await db.execute(sql`DELETE FROM file_attachments WHERE company_id = ${testCompanyId}`);
  const repo = new PostgresAttachmentRepository(db);
  for (let i = 1; i <= 45; i++) {
    const id = `ph060-file-${i}`;
    await db.execute(sql`
      INSERT INTO file_attachments (id, company_id, entity_type, entity_name, entity_id, file_name, mime_type, url, size, file_size, storage_provider, content_state, is_archived, created_at)
      VALUES (
        ${id},
        ${testCompanyId},
        'Vehicle',
        'Vehicle',
        ${testVehicleId},
        ${`documento-${String(i).padStart(2, '0')}.pdf`},
        'application/pdf',
        ${`attachment://${id}`},
        1024,
        1024,
        'R2',
        'AVAILABLE',
        false,
        NOW() - (${i} || ' seconds')::interval
      )
      ON CONFLICT (id) DO NOTHING
    `);
  }
  const pageSize = 10;

  const loadPage1 = await repo.findAllPaged(testCompanyId, { limit: pageSize, offset: 0, entityType: 'Vehicle', entityId: testVehicleId });
  assert.equal(loadPage1.items.length, 10, 'A 1a carga NAO pode trazer todos os 45 itens: deve trazer estritamente pageSize=10');
  assert.equal(loadPage1.total, 45, 'O servidor devolve total=45 para calculo de paginas');

  const loadPage2 = await repo.findAllPaged(testCompanyId, { limit: pageSize, offset: 10, entityType: 'Vehicle', entityId: testVehicleId });
  assert.equal(loadPage2.items.length, 10, 'A 2a pagina traz 10 itens');
  assert.notEqual(loadPage2.items[0].id, loadPage1.items[0].id, 'A 2a pagina nao pode repetir os itens da 1a pagina');

  const loadPage5 = await repo.findAllPaged(testCompanyId, { limit: pageSize, offset: 40, entityType: 'Vehicle', entityId: testVehicleId });
  assert.equal(loadPage5.items.length, 5, 'A ultima pagina traz os 5 itens restantes');

  console.log('✓ Real PostgresAttachmentRepository.findAllPaged pagination verified: First load fetched 10/45, page 2 fetched 10, page 5 fetched 5.');
} finally {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (prevStorageDir === undefined) delete process.env.ATTACHMENT_STORAGE_DIR;
  else process.env.ATTACHMENT_STORAGE_DIR = prevStorageDir;
  rmSync(tempStorageDir, { recursive: true, force: true });
}

console.log('--- ALL PH-060 TESTS PASSED SUCCESSFULLY ---');
