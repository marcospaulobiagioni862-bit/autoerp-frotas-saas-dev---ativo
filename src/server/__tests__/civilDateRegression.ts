import assert from 'node:assert/strict';
import React from 'react';
import TestRenderer from 'react-test-renderer';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { sql } from 'drizzle-orm';
import * as schema from '../../db/schema';
import { DocumentStatus, DriverStatus } from '../../types/enums';
import {
  DEFAULT_CIVIL_TIMEZONE,
  DEFAULT_DOCUMENT_ALERT_SETTINGS,
  diffCivilDays,
  evaluateCnhCompliance,
  toCivilDateString,
  todayCivilDate,
} from '../../shared/utils/civilDate';
import { addDays } from '../../shared/utils/date';
import {
  evaluateCnhStatus,
  evaluateCnhStatusDetailed,
  loadTenantCivilAlertConfig,
} from '../driverCnhStatus';
import {
  daysUntilExpiration,
  evaluateDocumentCompliance,
} from '../../domain/documents/documentPolicy';
import { evaluateCnhStatus as legacyDriverEvaluateCnhStatus } from '../../domain/services/DriverService';
import { FleetComplianceService } from '../../domain/services/FleetComplianceService';
import { PostgresDriverRepository } from '../../db/repositories/postgresDriverRepository';
import { PostgresDocumentRepository } from '../../db/repositories/postgresDocumentRepository';
import { AuthContext } from '../../hooks/useAuth';
import { DocumentClient } from '../../api/documentClient';
import { DriverClient } from '../../api/driverClient';
import { VehicleClient } from '../../api/vehicleClient';
import { AttachmentClient } from '../../api/attachmentClient';
import { ContractClient } from '../../api/contractClient';
import { TrafficTicketClient } from '../../api/trafficTicketClient';
import { FinanceObligationClient } from '../../api/financeObligationClient';
import { DetailAuthorityClient } from '../../api/detailAuthorityClient';
import { FinanceDepositClient } from '../../api/financeDepositClient';
import { DriversManagement } from '../../components/drivers/DriversManagement';
import { DriverCnhDocumentCard } from '../../components/drivers/DriverCnhDocumentCard';
import { DriverLegacyDetailsBridge } from '../../components/drivers/DriverLegacyDetailsBridge';

function collectText(node: any): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join('');
  if (node?.children) return collectText(node.children);
  return '';
}

export async function runCivilDateRegression(): Promise<void> {
  // 1. Cenário Crítico do AUTOERP-15:
  // Às 22:00 de Brasília em 2026-10-08, o servidor Render em UTC está em 2026-10-09T01:00:00Z.
  const nowUtc22hBrt = new Date('2026-10-09T01:00:00.000Z');

  // Confere que a data civil de hoje em Brasília ainda é 2026-10-08:
  const todayBrt = todayCivilDate('America/Sao_Paulo', nowUtc22hBrt);
  assert.equal(todayBrt, '2026-10-08', 'Data civil de Brasília às 22h deve ser 2026-10-08, não 2026-10-09');

  // Documento que vence amanhã (2026-10-09) NÃO pode aparecer como vencido às 22h do dia anterior:
  const daysTomorrow = diffCivilDays('2026-10-09', nowUtc22hBrt, 'America/Sao_Paulo');
  assert.equal(daysTomorrow, 1, 'Documento que vence amanhã deve ter exatamente 1 dia restante');

  // Documento que vence hoje (2026-10-08) NÃO pode aparecer como vencido ontem:
  const daysToday = diffCivilDays('2026-10-08', nowUtc22hBrt, 'America/Sao_Paulo');
  assert.equal(daysToday, 0, 'Documento que vence hoje deve ter exatamente 0 dias restantes');

  // Documento que venceu ontem (2026-10-07) tem -1 dia:
  const daysYesterday = diffCivilDays('2026-10-07', nowUtc22hBrt, 'America/Sao_Paulo');
  assert.equal(daysYesterday, -1, 'Documento que venceu ontem deve ter -1 dia');

  // 2. Integração com evaluateDocumentCompliance e daysUntilExpiration em documentPolicy:
  const complianceTomorrow = evaluateDocumentCompliance('2026-10-09', true, nowUtc22hBrt);
  assert.equal(complianceTomorrow.complianceStatus, DocumentStatus.EXPIRING_SOON);
  assert.equal(complianceTomorrow.daysToExpiration, 1);
  assert.equal(complianceTomorrow.alertStage, 'D1');

  const complianceToday = evaluateDocumentCompliance('2026-10-08', true, nowUtc22hBrt);
  assert.equal(complianceToday.complianceStatus, DocumentStatus.EXPIRING_SOON);
  assert.equal(complianceToday.daysToExpiration, 0);
  assert.equal(complianceToday.alertStage, 'DUE_TODAY');

  const complianceYesterday = evaluateDocumentCompliance('2026-10-07', true, nowUtc22hBrt);
  assert.equal(complianceYesterday.complianceStatus, DocumentStatus.EXPIRED);
  assert.equal(complianceYesterday.daysToExpiration, -1);
  assert.equal(complianceYesterday.alertStage, 'POST_DUE');

  // 3. Regra do CTB (art. 162, V) - Tolerância legal de 30 dias para CNH:
  // Expirada há 5 dias: está dentro do período de tolerância do CTB
  const cnhGrace = evaluateCnhCompliance('2026-10-03', { now: nowUtc22hBrt });
  assert.equal(cnhGrace.status, DocumentStatus.EXPIRED);
  assert.equal(cnhGrace.inGracePeriod, true, 'Deve estar no período de tolerância do CTB');
  assert.equal(cnhGrace.daysToExpiration, -5);
  assert.equal(cnhGrace.graceDaysRemaining, 25, 'Devem restar 25 dias de tolerância do CTB');

  // Expirada há 30 dias: último dia de tolerância do CTB
  const cnhGraceLastDay = evaluateCnhCompliance('2026-09-08', { now: nowUtc22hBrt });
  assert.equal(cnhGraceLastDay.status, DocumentStatus.EXPIRED);
  assert.equal(cnhGraceLastDay.inGracePeriod, true);
  assert.equal(cnhGraceLastDay.daysToExpiration, -30);
  assert.equal(cnhGraceLastDay.graceDaysRemaining, 0);

  // Expirada há 31 dias: tolerância do CTB esgotada
  const cnhGraceExceeded = evaluateCnhCompliance('2026-09-07', { now: nowUtc22hBrt });
  assert.equal(cnhGraceExceeded.status, DocumentStatus.EXPIRED);
  assert.equal(cnhGraceExceeded.inGracePeriod, false, 'Tolerância do CTB esgotada');
  assert.equal(cnhGraceExceeded.graceDaysRemaining, 0);

  // 4. evaluateCnhStatusDetailed e evaluateCnhStatus (fallback padrão 7/15 de DEFAULT_DOCUMENT_ALERT_SETTINGS):
  assert.equal(DEFAULT_DOCUMENT_ALERT_SETTINGS.redDays, 7);
  assert.equal(DEFAULT_DOCUMENT_ALERT_SETTINGS.yellowDays, 15);
  assert.equal(evaluateCnhStatus('2026-10-09', { now: nowUtc22hBrt }), DocumentStatus.EXPIRING_SOON);
  assert.equal(evaluateCnhStatus('2026-10-08', { now: nowUtc22hBrt }), DocumentStatus.EXPIRING_SOON);
  assert.equal(evaluateCnhStatus('2026-10-07', { now: nowUtc22hBrt }), DocumentStatus.EXPIRED);
  assert.equal(evaluateCnhStatus('2026-12-01', { now: nowUtc22hBrt }), DocumentStatus.VALID);
  assert.equal(evaluateCnhStatus(null), DocumentStatus.PENDING);
  assert.equal(evaluateCnhStatus(''), DocumentStatus.PENDING);

  // CNH vencendo em 20 dias (2026-10-28 a partir de 2026-10-08 22h BRT):
  // Sem limiar explícito -> cai no 7/15 padrão -> VALID / GREEN (não alerta com 30 fixo!)
  const eval20Default = evaluateCnhStatusDetailed('2026-10-28', { now: nowUtc22hBrt });
  assert.equal(eval20Default.daysToExpiration, 20);
  assert.equal(eval20Default.status, DocumentStatus.VALID, 'CNH em 20 dias deve ser VALID com fallback 7/15');
  assert.equal(eval20Default.color, 'GREEN');

  // Com limiar 7/15 explícito -> VALID / GREEN:
  const eval20With715 = evaluateCnhStatusDetailed('2026-10-28', { now: nowUtc22hBrt, redDays: 7, yellowDays: 15 });
  assert.equal(eval20With715.status, DocumentStatus.VALID);
  assert.equal(eval20With715.color, 'GREEN');

  // Com limiar 10/25 -> EXPIRING_SOON / YELLOW:
  const eval20With1025 = evaluateCnhStatusDetailed('2026-10-28', { now: nowUtc22hBrt, redDays: 10, yellowDays: 25 });
  assert.equal(eval20With1025.status, DocumentStatus.EXPIRING_SOON);
  assert.equal(eval20With1025.color, 'YELLOW');

  // Com limiar 20/30 -> EXPIRING_SOON / RED:
  const eval20With2030 = evaluateCnhStatusDetailed('2026-10-28', { now: nowUtc22hBrt, redDays: 20, yellowDays: 30 });
  assert.equal(eval20With2030.status, DocumentStatus.EXPIRING_SOON);
  assert.equal(eval20With2030.color, 'RED');

  // 5. DriverService.evaluateCnhStatus (7ª cópia unificada) e FleetComplianceService:
  const legacyAt22hBrt = legacyDriverEvaluateCnhStatus('2026-10-08', { now: nowUtc22hBrt });
  assert.equal(legacyAt22hBrt.status, DocumentStatus.EXPIRING_SOON);
  assert.equal(legacyAt22hBrt.daysToExpiration, 0, 'DriverService deve usar fuso America/Sao_Paulo às 22h BRT');
  const legacy20Default = legacyDriverEvaluateCnhStatus('2026-10-28', { now: nowUtc22hBrt });
  assert.equal(legacy20Default.status, DocumentStatus.VALID, 'DriverService deve respeitar fallback 7/15');
  const legacy20Custom = legacyDriverEvaluateCnhStatus('2026-10-28', { now: nowUtc22hBrt, yellowDays: 25 });
  assert.equal(legacy20Custom.status, DocumentStatus.EXPIRING_SOON, 'DriverService deve aceitar limiar configurável');
  assert.equal(FleetComplianceService.calculateDocumentStatus(addDays(todayCivilDate(), 20)), DocumentStatus.VALID);

  // 6. Normalização resiliente de timestamp com timezone:
  const normalized = toCivilDateString('2026-10-08T22:00:00-03:00', 'America/Sao_Paulo');
  assert.equal(normalized, '2026-10-08', 'toCivilDateString deve converter timestamp para a data civil correspondente');

  // 7. Integração com banco (PGlite isolado) para PostgresDriverRepository, PostgresDocumentRepository e loadTenantCivilAlertConfig:
  const pglite = new PGlite();
  const memDb = drizzle(pglite, { schema });
  await pglite.exec(`
    CREATE TABLE companies (
      id text PRIMARY KEY,
      name text NOT NULL,
      status text NOT NULL DEFAULT 'ACTIVE',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE tenant_operational_configs (
      company_id text PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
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
    CREATE TABLE drivers (
      id text PRIMARY KEY,
      company_id text NOT NULL,
      name text NOT NULL,
      cpf text NOT NULL,
      cnh text NOT NULL,
      active boolean NOT NULL DEFAULT true,
      rg text,
      birth_date text,
      phone text,
      whatsapp text,
      email text,
      marital_status text,
      profession text,
      mother_name text,
      pix_key text,
      address_street text,
      address_number text,
      address_complement text,
      address_neighborhood text,
      address_city text,
      address_state text,
      address_zip_code text,
      address_residence_type text,
      address_residence_type_other text,
      address_condominium_name text,
      address_block_tower text,
      address_unit text,
      address_floor text,
      address_reference text,
      cnh_category text,
      cnh_expiration text,
      cnh_ear boolean,
      app_platforms text[] NOT NULL DEFAULT ARRAY[]::text[],
      status text NOT NULL DEFAULT 'ACTIVE',
      photo_url text,
      notes text,
      is_archived boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE vehicles (
      id text PRIMARY KEY,
      company_id text NOT NULL,
      current_driver_id text,
      current_contract_id text,
      is_archived boolean NOT NULL DEFAULT false,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE documents (
      id text PRIMARY KEY,
      company_id text NOT NULL,
      subject_type text NOT NULL,
      subject_id text NOT NULL,
      document_type text NOT NULL,
      document_number text,
      reference_year integer,
      issue_date text,
      expiration_date text,
      attachment_id text,
      version_number integer NOT NULL DEFAULT 1,
      supersedes_document_id text,
      is_current boolean NOT NULL DEFAULT true,
      is_archived boolean NOT NULL DEFAULT false,
      cost numeric NOT NULL DEFAULT 0,
      payable_id text,
      notes text,
      created_by text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  const companyId = 'co-civil-threshold';
  const todayDefault = todayCivilDate(DEFAULT_CIVIL_TIMEZONE);
  const expIn20Days = addDays(todayDefault, 20);
  await memDb.execute(sql`INSERT INTO companies (id, name, status) VALUES (${companyId}, 'Locadora Limiar', 'ACTIVE')`);
  await memDb.execute(sql`
    INSERT INTO drivers (id, company_id, name, cpf, cnh, cnh_category, cnh_expiration, status)
    VALUES ('drv-20d', ${companyId}, 'Motorista 20 Dias', '52998224725', '12345678900', 'B', ${expIn20Days}, 'ACTIVE')
  `);
  await memDb.execute(sql`
    INSERT INTO documents (id, company_id, subject_type, subject_id, document_type, expiration_date, attachment_id, created_by)
    VALUES ('doc-20d', ${companyId}, 'DRIVER', 'drv-20d', 'CNH', ${expIn20Days}, 'att-1', 'usr-1')
  `);

  // Sem config persistida -> fallback 7/15 e America/Sao_Paulo -> 20 dias = VALID
  const fallbackCfg = await loadTenantCivilAlertConfig(memDb, companyId);
  assert.deepEqual(fallbackCfg, { redDays: 7, yellowDays: 15, timeZone: DEFAULT_CIVIL_TIMEZONE });
  const driverRepo = new PostgresDriverRepository(memDb);
  const docRepo = new PostgresDocumentRepository(memDb);
  assert.equal((await driverRepo.findByIdForCompany(companyId, 'drv-20d'))?.cnhStatus, DocumentStatus.VALID);
  assert.equal((await docRepo.findByIdForCompany(companyId, 'doc-20d'))?.complianceStatus, DocumentStatus.VALID);

  // Config explícita 7/15 -> 20 dias = VALID
  await memDb.execute(sql`
    INSERT INTO tenant_operational_configs (company_id, timezone, document_red_days, document_yellow_days, updated_by)
    VALUES (${companyId}, 'America/Sao_Paulo', 7, 15, 'usr-1')
  `);
  const cfg715 = await loadTenantCivilAlertConfig(memDb, companyId);
  assert.deepEqual(cfg715, { redDays: 7, yellowDays: 15, timeZone: 'America/Sao_Paulo' });
  assert.equal((await driverRepo.findByIdForCompany(companyId, 'drv-20d'))?.cnhStatus, DocumentStatus.VALID);
  assert.equal((await docRepo.findByIdForCompany(companyId, 'doc-20d'))?.complianceStatus, DocumentStatus.VALID);

  // Config atualizada para 10/25 e fuso America/Manaus -> mesmo motorista/documento em 20 dias = EXPIRING_SOON
  await memDb.execute(sql`
    UPDATE tenant_operational_configs
    SET document_red_days = 10, document_yellow_days = 25, timezone = 'America/Manaus'
    WHERE company_id = ${companyId}
  `);
  const cfg1025 = await loadTenantCivilAlertConfig(memDb, companyId);
  assert.deepEqual(cfg1025, { redDays: 10, yellowDays: 25, timeZone: 'America/Manaus' });
  assert.equal((await driverRepo.findByIdForCompany(companyId, 'drv-20d'))?.cnhStatus, DocumentStatus.EXPIRING_SOON);
  assert.equal((await docRepo.findByIdForCompany(companyId, 'doc-20d'))?.complianceStatus, DocumentStatus.EXPIRING_SOON);
  await pglite.close();

  // 8. Portão de UI real (React TestRenderer): 7/15 vs 10/25 com CNH vencendo em 20 dias
  const { act } = TestRenderer;
  const prevActEnv = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  const prevWindow = (globalThis as any).window;
  const prevAlertSettings = DocumentClient.alertSettings;
  const prevDriverList = DriverClient.list;
  const prevDriverGet = DriverClient.get;
  const prevVehicleList = VehicleClient.list;
  const prevAttachmentList = AttachmentClient.list;
  const prevContractList = ContractClient.list;
  const prevTicketList = TrafficTicketClient.list;
  const prevReceivableList = FinanceObligationClient.listReceivables;
  const prevAuditList = DetailAuthorityClient.listAudit;
  const prevCommList = DetailAuthorityClient.listDriverCommunications;
  const prevDepositGet = FinanceDepositClient.getByContract;

  const sampleDriver: any = {
    id: 'drv-ui-20d',
    companyId,
    fullName: 'Motorista Limiar 20d',
    cpf: '52998224725',
    birthDate: '1990-01-01',
    phone: '11999999999',
    whatsapp: '11999999999',
    address: { street: 'Rua A', number: '10', neighborhood: 'Centro', city: 'São Paulo', state: 'SP', zipCode: '01001000' },
    cnhNumber: '12345678900',
    cnhCategory: 'B',
    cnhExpiration: expIn20Days,
    cnhStatus: DocumentStatus.VALID,
    appPlatforms: ['Uber'],
    status: DriverStatus.ACTIVE,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  let currentUiSettings = { redDays: 7, yellowDays: 15 };
  try {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).window = { addEventListener() {}, removeEventListener() {} };
    DocumentClient.alertSettings = async () => currentUiSettings;
    DriverClient.list = async () => [sampleDriver];
    DriverClient.get = async () => sampleDriver;
    VehicleClient.list = async () => [];
    AttachmentClient.list = async () => [{
      id: 'att-cnh-20d',
      companyId,
      entityType: 'Driver',
      entityId: sampleDriver.id,
      documentType: 'CNH',
      fileName: 'cnh.pdf',
      mimeType: 'application/pdf',
      url: '/api/attachments/att-cnh-20d/content',
      size: 1024,
      storageProvider: 'SERVER_FS',
      contentState: 'AVAILABLE',
      isArchived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    } as any];
    ContractClient.list = async () => [];
    TrafficTicketClient.list = async () => [];
    FinanceObligationClient.listReceivables = async () => [];
    DetailAuthorityClient.listAudit = async () => [];
    DetailAuthorityClient.listDriverCommunications = async () => [];
    FinanceDepositClient.getByContract = async () => null;

    const authValue: any = {
      user: { id: 'usr-ui', userId: 'usr-ui', companyId, name: 'Admin', role: 'ADMIN', active: true, permissions: ['*'] },
      authMode: 'server-session',
      logout: async () => {},
    };

    const renderWithSettings = async (settings: { redDays: number; yellowDays: number }) => {
      currentUiSettings = settings;
      let mgmtTree: any;
      let cardTree: any;
      await act(async () => {
        mgmtTree = TestRenderer.create(
          React.createElement(
            AuthContext.Provider,
            { value: authValue },
            React.createElement(DriversManagement, { companyId })
          )
        );
        cardTree = TestRenderer.create(
          React.createElement(
            AuthContext.Provider,
            { value: authValue },
            React.createElement(DriverCnhDocumentCard, { driverId: sampleDriver.id })
          )
        );
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      const mgmtText = collectText(mgmtTree.toJSON());
      const cardText = collectText(cardTree.toJSON());
      const bridgeSummary = await new DriverLegacyDetailsBridge().getSupplementalSummary(sampleDriver);
      await act(async () => {
        mgmtTree.unmount();
        cardTree.unmount();
      });
      return { mgmtText, cardText, bridgeSummary };
    };

    // Caso 1: limiar 7/15 -> CNH vencendo em 20 dias NÃO deve alertar na tela
    const ui715 = await renderWithSettings({ redDays: 7, yellowDays: 15 });
    assert.equal(ui715.mgmtText.includes('Válida (20d)'), true, 'DriversManagement deve mostrar Válida (20d) com 7/15');
    assert.equal(ui715.mgmtText.includes('Vence em 20d'), false, 'DriversManagement NÃO deve alertar Vence em 20d com 7/15');
    assert.equal(ui715.cardText.includes('Válida (20d restantes)'), true, 'DriverCnhDocumentCard deve mostrar Válida (20d restantes) com 7/15');
    assert.equal(ui715.cardText.includes('Vence em 20d'), false, 'DriverCnhDocumentCard NÃO deve alertar Vence em 20d com 7/15');
    assert.equal(ui715.bridgeSummary.cnhAlert.status, DocumentStatus.VALID, 'DriverLegacyDetailsBridge NÃO deve alertar com 7/15');

    // Caso 2: limiar 10/25 -> mesma CNH vencendo em 20 dias DEVE alertar na tela
    const ui1025 = await renderWithSettings({ redDays: 10, yellowDays: 25 });
    assert.equal(ui1025.mgmtText.includes('Vence em 20d'), true, 'DriversManagement deve alertar Vence em 20d com 10/25');
    assert.equal(ui1025.cardText.includes('Vence em 20d'), true, 'DriverCnhDocumentCard deve alertar Vence em 20d com 10/25');
    assert.equal(ui1025.bridgeSummary.cnhAlert.status, DocumentStatus.EXPIRING_SOON, 'DriverLegacyDetailsBridge deve alertar EXPIRING_SOON com 10/25');
  } finally {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    (globalThis as any).window = prevWindow;
    DocumentClient.alertSettings = prevAlertSettings;
    DriverClient.list = prevDriverList;
    DriverClient.get = prevDriverGet;
    VehicleClient.list = prevVehicleList;
    AttachmentClient.list = prevAttachmentList;
    ContractClient.list = prevContractList;
    TrafficTicketClient.list = prevTicketList;
    FinanceObligationClient.listReceivables = prevReceivableList;
    DetailAuthorityClient.listAudit = prevAuditList;
    DetailAuthorityClient.listDriverCommunications = prevCommList;
    FinanceDepositClient.getByContract = prevDepositGet;
  }

  console.log('✓ civilDateRegression: todos os testes de data civil, CTB, limiar configurável, banco e UI passaram com sucesso.');
}

if (process.argv[1]?.endsWith('civilDateRegression.ts')) {
  runCivilDateRegression().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
