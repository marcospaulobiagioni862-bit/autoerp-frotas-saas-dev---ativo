import { randomUUID } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { UnitOfWork } from '../db/uow';
import { db } from '../db/index';
import {
  vehicleTaxCalendar,
  vehicles,
  accountPayables,
  financialCategories,
  tenantOperationalConfigs,
} from '../db/schema';
import { FinancialAuthorizationService } from '../domain/finance/FinancialAuthorizationService';
import { AuditAction } from '../types/enums';
import type { AuthenticatedPrincipal } from './auth';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export class VehicleTaxCalendarValidationError extends Error {}

import officialSpData from './data/officialSpTaxCalendar.json';

export interface OfficialSpYearSchedule {
  source: string;
  ipva: Record<string | number, { cotaUnica: string; parcelas: string[] }>;
  licenciamento: Record<string | number, string>;
}

export const OFFICIAL_SP_SCHEDULES: Record<number, OfficialSpYearSchedule> = officialSpData as any;

export type VehicleTaxType = 'IPVA_COTA_UNICA' | 'IPVA_PARCELADO' | 'LICENCIAMENTO';
export const VEHICLE_TAX_TYPES: readonly VehicleTaxType[] = ['IPVA_COTA_UNICA', 'IPVA_PARCELADO', 'LICENCIAMENTO'];

export type VehicleTaxCalendarSource = 'OFFICIAL_PRESET' | 'MANUAL';
export const DEFAULT_AUTO_GENERATE_OFFICIAL_TAX_PAYABLES = true;
export const DEFAULT_SP_IPVA_RATE = 0.04;

export interface VehicleTaxCalendarEntry {
  id: string;
  uf: string;
  referenceYear: number;
  plateLastDigit: number;
  taxType: VehicleTaxType;
  installment: number;
  dueDate: string;
  source: VehicleTaxCalendarSource;
  notes: string | null;
}

export function isOfficialCalendarEntrySource(source: unknown): boolean {
  return String(source || '').trim().toUpperCase() === 'OFFICIAL_PRESET';
}

export function estimateVehicleIpvaAmount(vehicle: {
  currentValue?: unknown;
  acquisitionValue?: unknown;
}): number {
  const current = Number(vehicle.currentValue ?? 0);
  const acquisition = Number(vehicle.acquisitionValue ?? 0);
  const baseValue = Number.isFinite(current) && current > 0
    ? current
    : Number.isFinite(acquisition) && acquisition > 0
      ? acquisition
      : 0;
  if (baseValue <= 0) return 0;
  return Math.round(baseValue * DEFAULT_SP_IPVA_RATE * 100) / 100;
}

/**
 * Último dígito NUMÉRICO da placa.
 */
export function plateLastDigit(plate: string): number | null {
  const digitsOnly = String(plate || '').replace(/\D/g, '');
  if (!digitsOnly) return null;
  return Number(digitsOnly[digitsOnly.length - 1]);
}

function assertYear(value: unknown): number {
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new VehicleTaxCalendarValidationError();
  return year;
}

function assertUf(value: unknown): string {
  const uf = String(value || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(uf)) throw new VehicleTaxCalendarValidationError();
  return uf;
}

function assertDigit(value: unknown): number {
  const digit = Number(value);
  if (!Number.isInteger(digit) || digit < 0 || digit > 9) throw new VehicleTaxCalendarValidationError();
  return digit;
}

function assertTaxType(value: unknown): VehicleTaxType {
  const taxType = String(value || '').trim().toUpperCase() as VehicleTaxType;
  if (!VEHICLE_TAX_TYPES.includes(taxType)) throw new VehicleTaxCalendarValidationError();
  return taxType;
}

function assertInstallment(value: unknown): number {
  const installment = value === undefined || value === null || value === '' ? 1 : Number(value);
  if (!Number.isInteger(installment) || installment < 1 || installment > 12) throw new VehicleTaxCalendarValidationError();
  return installment;
}

function assertDueDate(value: unknown): string {
  const dueDate = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new VehicleTaxCalendarValidationError();
  const parsed = new Date(`${dueDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dueDate) {
    throw new VehicleTaxCalendarValidationError();
  }
  return dueDate;
}

function normalizeSource(value: unknown): VehicleTaxCalendarSource {
  return String(value || '').trim().toUpperCase() === 'OFFICIAL_PRESET' ? 'OFFICIAL_PRESET' : 'MANUAL';
}

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  return Array.isArray(result?.rows) ? result.rows : [];
}

async function hasTaxCalendarSourceColumn(tx: any): Promise<boolean> {
  try {
    const res = await tx.execute(sql`
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'vehicle_tax_calendar' AND column_name = 'source'
      LIMIT 1
    `);
    return rowsOf(res).length > 0;
  } catch {
    return false;
  }
}

async function hasAutoTaxSettingColumn(tx: any): Promise<boolean> {
  try {
    const res = await tx.execute(sql`
      SELECT 1 FROM information_schema.columns
      WHERE table_name = 'tenant_operational_configs' AND column_name = 'auto_generate_official_tax_payables'
      LIMIT 1
    `);
    return rowsOf(res).length > 0;
  } catch {
    return false;
  }
}

async function readAutoGenerateOfficialTaxFlag(tx: any, companyId: string): Promise<boolean> {
  if (!(await hasAutoTaxSettingColumn(tx))) {
    return DEFAULT_AUTO_GENERATE_OFFICIAL_TAX_PAYABLES;
  }
  const res = await tx.execute(sql`
    SELECT auto_generate_official_tax_payables
    FROM tenant_operational_configs
    WHERE company_id = ${companyId}
    LIMIT 1
  `);
  const row = rowsOf(res)[0];
  if (!row || row.auto_generate_official_tax_payables === undefined || row.auto_generate_official_tax_payables === null) {
    return DEFAULT_AUTO_GENERATE_OFFICIAL_TAX_PAYABLES;
  }
  return Boolean(row.auto_generate_official_tax_payables);
}

async function insertTaxIpvaPayablesInTx(
  tx: any,
  companyId: string,
  input: {
    vehicle: { id: string; plate: string; registrationState?: string | null };
    referenceYear: number;
    taxType: 'IPVA_COTA_UNICA' | 'IPVA_PARCELADO';
    totalAmount: number;
    calendarEntries: Array<{ dueDate: string; source?: string | null }>;
  },
): Promise<{ items: any[]; skippedDuplicate: boolean }> {
  const { vehicle, referenceYear, taxType, totalAmount, calendarEntries } = input;
  const originId = `tax-ipva-${vehicle.id}-${referenceYear}`;

  const existingPayables = await tx
    .select()
    .from(accountPayables)
    .where(and(
      eq(accountPayables.companyId, companyId),
      eq(accountPayables.vehicleId, vehicle.id),
      eq(accountPayables.originType, 'TAX_IPVA'),
      eq(accountPayables.originId, originId),
    ));

  const activeExisting = (existingPayables || []).filter((p: any) => !p.cancelledAt && p.status !== 'CANCELLED');
  if (activeExisting.length > 0) {
    return { items: [], skippedDuplicate: true };
  }

  await tx.execute(sql`
    UPDATE account_payables
    SET period_ref = period_ref || '-CANCELLED-' || substr(id, 1, 8),
        installment_number = NULL,
        updated_at = NOW()
    WHERE company_id = ${companyId}
      AND origin_type = 'TAX_IPVA'
      AND origin_id = ${originId}
      AND cancelled_at IS NOT NULL
      AND period_ref IS NOT NULL
      AND period_ref NOT LIKE '%-CANCELLED-%'
  `);

  const categories = await tx
    .select()
    .from(financialCategories)
    .where(and(eq(financialCategories.companyId, companyId), eq(financialCategories.type, 'EXPENSE')));

  let targetCategory = (categories || []).find((c: any) =>
    String(c.name || '').toLowerCase().includes('ipva') ||
    String(c.name || '').toLowerCase().includes('documenta') ||
    String(c.name || '').toLowerCase().includes('imposto'),
  );

  if (!targetCategory) {
    const catId = `cat-tax-${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const createdCat = {
      id: catId,
      companyId,
      name: 'IPVA e Documentação',
      type: 'EXPENSE',
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await tx.insert(financialCategories).values(createdCat);
    targetCategory = createdCat;
  }

  const now = new Date().toISOString();
  const competenceDate = `${toIsoDate(referenceYear, 1, 1)}T00:00:00.000Z`;
  const createdPayables: any[] = [];

  if (taxType === 'IPVA_COTA_UNICA') {
    const entry = calendarEntries[0];
    const roundedAmount = (Math.round(totalAmount * 100) / 100).toFixed(2);
    const payable = {
      id: randomUUID(),
      companyId,
      originType: 'TAX_IPVA',
      originId,
      vehicleId: vehicle.id,
      driverId: null,
      contractId: null,
      categoryId: targetCategory.id,
      description: `IPVA ${referenceYear} - Cota Única - ${vehicle.plate}`,
      originalAmount: roundedAmount,
      discountAmount: '0',
      fineAmount: '0',
      interestAmount: '0',
      additionalAmount: '0',
      updatedAmount: roundedAmount,
      paidAmount: '0',
      balanceAmount: roundedAmount,
      dueDate: `${String(entry.dueDate).slice(0, 10)}T00:00:00.000Z`,
      competenceDate,
      status: 'PENDING',
      installmentGroupId: null,
      installmentNumber: 1,
      totalInstallments: 1,
      periodRef: `IPVA-${referenceYear}-UNICA`,
      createdAt: now,
      updatedAt: now,
    };
    await tx.insert(accountPayables).values(payable);
    createdPayables.push(payable);
  } else {
    const installmentGroupId = randomUUID();
    const count = 5;
    const totalCents = Math.round(totalAmount * 100);
    const baseCents = Math.floor(totalCents / count);
    const remainderCents = totalCents - (baseCents * count);

    for (let i = 0; i < count; i++) {
      const entry = calendarEntries[i];
      const cents = i === 0 ? baseCents + remainderCents : baseCents;
      const installmentAmount = (cents / 100).toFixed(2);
      const installmentNum = i + 1;

      const payable = {
        id: randomUUID(),
        companyId,
        originType: 'TAX_IPVA',
        originId,
        vehicleId: vehicle.id,
        driverId: null,
        contractId: null,
        categoryId: targetCategory.id,
        description: `IPVA ${referenceYear} - Parcela ${installmentNum}/${count} - ${vehicle.plate}`,
        originalAmount: installmentAmount,
        discountAmount: '0',
        fineAmount: '0',
        interestAmount: '0',
        additionalAmount: '0',
        updatedAmount: installmentAmount,
        paidAmount: '0',
        balanceAmount: installmentAmount,
        dueDate: `${String(entry.dueDate).slice(0, 10)}T00:00:00.000Z`,
        competenceDate,
        status: 'PENDING',
        installmentGroupId,
        installmentNumber: installmentNum,
        totalInstallments: count,
        periodRef: `IPVA-${referenceYear}-P${installmentNum}`,
        createdAt: now,
        updatedAt: now,
      };
      await tx.insert(accountPayables).values(payable);
      createdPayables.push(payable);
    }
  }

  return { items: createdPayables, skippedDuplicate: false };
}

export class VehicleTaxCalendarAuthority {
  static async list(companyId: string, filters: { uf?: string; referenceYear?: number } = {}): Promise<VehicleTaxCalendarEntry[]> {
    return await UnitOfWork.run(companyId, async (context: any) => {
      const tx = context.getRawTransaction?.() || db;
      const hasSource = await hasTaxCalendarSourceColumn(tx);
      const conditions = [eq(vehicleTaxCalendar.companyId, companyId)];
      if (filters.uf) conditions.push(eq(vehicleTaxCalendar.uf, assertUf(filters.uf)));
      if (filters.referenceYear) conditions.push(eq(vehicleTaxCalendar.referenceYear, assertYear(filters.referenceYear)));
      const rows = await tx
        .select({
          id: vehicleTaxCalendar.id,
          uf: vehicleTaxCalendar.uf,
          referenceYear: vehicleTaxCalendar.referenceYear,
          plateLastDigit: vehicleTaxCalendar.plateLastDigit,
          taxType: vehicleTaxCalendar.taxType,
          installment: vehicleTaxCalendar.installment,
          dueDate: vehicleTaxCalendar.dueDate,
          ...(hasSource ? { source: vehicleTaxCalendar.source } : {}),
          notes: vehicleTaxCalendar.notes,
        })
        .from(vehicleTaxCalendar)
        .where(and(...conditions))
        .orderBy(asc(vehicleTaxCalendar.plateLastDigit), asc(vehicleTaxCalendar.taxType), asc(vehicleTaxCalendar.installment));
      return rows.map((row: any) => ({
        id: row.id,
        uf: row.uf,
        referenceYear: row.referenceYear,
        plateLastDigit: row.plateLastDigit,
        taxType: row.taxType as VehicleTaxType,
        installment: row.installment,
        dueDate: String(row.dueDate).slice(0, 10),
        source: normalizeSource(row.source),
        notes: row.notes ?? null,
      }));
    });
  }

  /** Vencimentos de um veículo no ano, a partir do último dígito da placa. */
  static async forVehicle(
    companyId: string,
    input: { plate: string; uf: string; referenceYear: number; vehicleId?: string },
  ): Promise<{
    plateLastDigit: number | null;
    entries: VehicleTaxCalendarEntry[];
    generatedPayablesCount: number;
    generatedPayablesTotal: number;
  }> {
    const digit = plateLastDigit(input.plate);
    if (digit === null) {
      return { plateLastDigit: null, entries: [], generatedPayablesCount: 0, generatedPayablesTotal: 0 };
    }
    const all = await VehicleTaxCalendarAuthority.list(companyId, {
      uf: input.uf,
      referenceYear: input.referenceYear,
    });
    const entries = all.filter((entry) => entry.plateLastDigit === digit);

    let generatedPayablesCount = 0;
    let generatedPayablesTotal = 0;
    if (input.vehicleId) {
      const originId = `tax-ipva-${input.vehicleId}-${assertYear(input.referenceYear)}`;
      const stats = await UnitOfWork.run(companyId, async (context: any) => {
        const tx = context.getRawTransaction?.();
        if (!tx) return { count: 0, total: 0 };
        const res = await tx.execute(sql`
          SELECT COUNT(*)::int AS cnt, COALESCE(SUM(original_amount::numeric), 0)::numeric AS total
          FROM account_payables
          WHERE company_id = ${companyId}
            AND vehicle_id = ${input.vehicleId}
            AND origin_type = 'TAX_IPVA'
            AND origin_id = ${originId}
            AND cancelled_at IS NULL
            AND status <> 'CANCELLED'
        `);
        const row = rowsOf(res)[0];
        return { count: Number(row?.cnt || 0), total: Number(row?.total || 0) };
      });
      generatedPayablesCount = stats.count;
      generatedPayablesTotal = stats.total;
    }

    return {
      plateLastDigit: digit,
      entries,
      generatedPayablesCount,
      generatedPayablesTotal,
    };
  }

  static async getAutoGenerateSetting(companyId: string): Promise<{ autoGenerateOfficialTaxPayables: boolean }> {
    return await UnitOfWork.run(companyId, async (context: any) => {
      const tx = context.getRawTransaction?.();
      if (!tx) return { autoGenerateOfficialTaxPayables: DEFAULT_AUTO_GENERATE_OFFICIAL_TAX_PAYABLES };
      return {
        autoGenerateOfficialTaxPayables: await readAutoGenerateOfficialTaxFlag(tx, companyId),
      };
    });
  }

  static async updateAutoGenerateSetting(
    companyId: string,
    actor: AuthenticatedPrincipal | { userId: string; name?: string },
    enabled: boolean,
  ): Promise<{ autoGenerateOfficialTaxPayables: boolean }> {
    const cleanEnabled = Boolean(enabled);
    return await UnitOfWork.run(companyId, async (context: any) => {
      const tx = context.getRawTransaction?.();
      if (!tx) throw new Error('Vehicle tax calendar persistence unavailable');
      if (!(await hasAutoTaxSettingColumn(tx))) {
        throw new Error('Migration 0102 required for auto_generate_official_tax_payables');
      }
      const prev = await readAutoGenerateOfficialTaxFlag(tx, companyId);
      const now = new Date().toISOString();
      await tx
        .insert(tenantOperationalConfigs)
        .values({
          companyId,
          autoGenerateOfficialTaxPayables: cleanEnabled,
          updatedBy: actor.userId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: tenantOperationalConfigs.companyId,
          set: {
            autoGenerateOfficialTaxPayables: cleanEnabled,
            updatedBy: actor.userId,
            updatedAt: now,
          },
        });
      await context.getAuditLogRepo?.()?.create?.({
        id: randomUUID(),
        companyId,
        entityName: 'TenantOperationalConfig',
        entityId: companyId,
        action: AuditAction.UPDATE,
        previousState: JSON.stringify({ autoGenerateOfficialTaxPayables: prev }),
        newState: JSON.stringify({ autoGenerateOfficialTaxPayables: cleanEnabled }),
        userId: actor.userId,
        userName: actor.name || 'Admin',
        timestamp: now,
      });
      return { autoGenerateOfficialTaxPayables: cleanEnabled };
    });
  }

  static async upsert(
    companyId: string,
    actorId: string,
    input: { uf: unknown; referenceYear: unknown; plateLastDigit: unknown; taxType: unknown; installment?: unknown; dueDate: unknown; notes?: unknown },
  ): Promise<VehicleTaxCalendarEntry> {
    const uf = assertUf(input.uf);
    const referenceYear = assertYear(input.referenceYear);
    const digit = assertDigit(input.plateLastDigit);
    const taxType = assertTaxType(input.taxType);
    const installment = assertInstallment(input.installment);
    const dueDate = assertDueDate(input.dueDate);
    if (taxType !== 'IPVA_PARCELADO' && installment !== 1) throw new VehicleTaxCalendarValidationError();
    const notes = input.notes === undefined || input.notes === null ? null : String(input.notes).slice(0, 500);

    return await UnitOfWork.run(companyId, async (context: any) => {
      const tx = context.getRawTransaction?.();
      if (!tx) throw new Error('Vehicle tax calendar persistence unavailable');
      const hasSource = await hasTaxCalendarSourceColumn(tx);
      const now = new Date().toISOString();
      const id = randomUUID();
      if (hasSource) {
        await tx.execute(sql`
          INSERT INTO vehicle_tax_calendar
            (id, company_id, uf, reference_year, plate_last_digit, tax_type, installment, due_date, source, notes, created_by, created_at, updated_at)
          VALUES
            (${id}, ${companyId}, ${uf}, ${referenceYear}, ${digit}, ${taxType}, ${installment}, ${dueDate}, 'MANUAL', ${notes}, ${actorId}, ${now}, ${now})
          ON CONFLICT (company_id, uf, reference_year, plate_last_digit, tax_type, installment)
          DO UPDATE SET due_date = EXCLUDED.due_date, source = 'MANUAL', notes = EXCLUDED.notes, updated_at = EXCLUDED.updated_at
        `);
      } else {
        await tx.execute(sql`
          INSERT INTO vehicle_tax_calendar
            (id, company_id, uf, reference_year, plate_last_digit, tax_type, installment, due_date, notes, created_by, created_at, updated_at)
          VALUES
            (${id}, ${companyId}, ${uf}, ${referenceYear}, ${digit}, ${taxType}, ${installment}, ${dueDate}, ${notes}, ${actorId}, ${now}, ${now})
          ON CONFLICT (company_id, uf, reference_year, plate_last_digit, tax_type, installment)
          DO UPDATE SET due_date = EXCLUDED.due_date, notes = EXCLUDED.notes, updated_at = EXCLUDED.updated_at
        `);
      }
      return { id, uf, referenceYear, plateLastDigit: digit, taxType, installment, dueDate, source: 'MANUAL', notes };
    });
  }

  /**
   * Dispara geração automática de IPVA para veículos da UF/ano SOMENTE quando:
   *  1) a chave da empresa `auto_generate_official_tax_payables` está ligada (default true);
   *  2) a linha de calendário tem `source = 'OFFICIAL_PRESET'` (linhas MANUAL exigem confirmação explícita);
   *  3) não existem títulos ativos de TAX_IPVA para o veículo/ano (idempotência).
   */
  static async autoGenerateOfficialTaxPayablesForYear(
    companyId: string,
    actor: AuthenticatedPrincipal | { userId: string; name?: string },
    input: { uf: string; referenceYear: number; defaultTotalAmount?: number },
  ): Promise<{
    autoGenerateEnabled: boolean;
    generatedPayablesCount: number;
    generatedVehiclesCount: number;
    skippedExistingCount: number;
    skippedManualCount: number;
    skippedZeroValueCount: number;
  }> {
    const uf = assertUf(input.uf);
    const referenceYear = assertYear(input.referenceYear);

    return await UnitOfWork.run(companyId, async (context: any) => {
      const tx = context.getRawTransaction?.();
      if (!tx) throw new Error('Vehicle tax calendar persistence unavailable');
      return await VehicleTaxCalendarAuthority.autoGenerateOfficialTaxPayablesInTx(
        tx,
        context,
        companyId,
        actor,
        { uf, referenceYear, defaultTotalAmount: input.defaultTotalAmount },
      );
    });
  }

  private static async autoGenerateOfficialTaxPayablesInTx(
    tx: any,
    context: any,
    companyId: string,
    actor: { userId: string; name?: string },
    input: { uf: string; referenceYear: number; defaultTotalAmount?: number },
  ): Promise<{
    autoGenerateEnabled: boolean;
    generatedPayablesCount: number;
    generatedVehiclesCount: number;
    skippedExistingCount: number;
    skippedManualCount: number;
    skippedZeroValueCount: number;
  }> {
    const autoGenerateEnabled = await readAutoGenerateOfficialTaxFlag(tx, companyId);
    if (!autoGenerateEnabled) {
      return {
        autoGenerateEnabled: false,
        generatedPayablesCount: 0,
        generatedVehiclesCount: 0,
        skippedExistingCount: 0,
        skippedManualCount: 0,
        skippedZeroValueCount: 0,
      };
    }

    const companyVehicles = await tx
      .select()
      .from(vehicles)
      .where(and(eq(vehicles.companyId, companyId), eq(vehicles.isArchived, false)));

    const eligibleVehicles = (companyVehicles || []).filter((v: any) => {
      const vUf = v.registrationState ? String(v.registrationState).trim().toUpperCase() : 'SP';
      return vUf === input.uf && plateLastDigit(v.plate) !== null;
    });

    if (eligibleVehicles.length === 0) {
      return {
        autoGenerateEnabled: true,
        generatedPayablesCount: 0,
        generatedVehiclesCount: 0,
        skippedExistingCount: 0,
        skippedManualCount: 0,
        skippedZeroValueCount: 0,
      };
    }

    await FinancialAuthorizationService.authorize(
      actor.userId,
      companyId,
      'PAYABLE_CREATE',
      context,
    );

    const hasSource = await hasTaxCalendarSourceColumn(tx);
    const calendarRows = await tx
      .select({
        plateLastDigit: vehicleTaxCalendar.plateLastDigit,
        taxType: vehicleTaxCalendar.taxType,
        dueDate: vehicleTaxCalendar.dueDate,
        ...(hasSource ? { source: vehicleTaxCalendar.source } : {}),
      })
      .from(vehicleTaxCalendar)
      .where(and(
        eq(vehicleTaxCalendar.companyId, companyId),
        eq(vehicleTaxCalendar.uf, input.uf),
        eq(vehicleTaxCalendar.referenceYear, input.referenceYear),
        eq(vehicleTaxCalendar.taxType, 'IPVA_COTA_UNICA'),
      ))
      .orderBy(asc(vehicleTaxCalendar.installment));

    const entryByDigit = new Map<number, { dueDate: string; source: VehicleTaxCalendarSource }>();
    for (const row of calendarRows || []) {
      entryByDigit.set(Number(row.plateLastDigit), {
        dueDate: String(row.dueDate).slice(0, 10),
        source: normalizeSource(row.source),
      });
    }

    let generatedPayablesCount = 0;
    let generatedVehiclesCount = 0;
    let skippedExistingCount = 0;
    let skippedManualCount = 0;
    let skippedZeroValueCount = 0;

    for (const vehicle of eligibleVehicles) {
      const digit = plateLastDigit(vehicle.plate);
      if (digit === null) continue;
      const entry = entryByDigit.get(digit);
      if (!entry) continue;

      if (!isOfficialCalendarEntrySource(entry.source)) {
        skippedManualCount += 1;
        continue;
      }

      const estimated = estimateVehicleIpvaAmount(vehicle);
      const totalAmount = estimated > 0
        ? estimated
        : Number(input.defaultTotalAmount || 0);
      if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
        skippedZeroValueCount += 1;
        continue;
      }

      const inserted = await insertTaxIpvaPayablesInTx(tx, companyId, {
        vehicle,
        referenceYear: input.referenceYear,
        taxType: 'IPVA_COTA_UNICA',
        totalAmount,
        calendarEntries: [entry],
      });
      if (inserted.skippedDuplicate) {
        skippedExistingCount += 1;
      } else {
        generatedVehiclesCount += 1;
        generatedPayablesCount += inserted.items.length;
      }
    }

    return {
      autoGenerateEnabled: true,
      generatedPayablesCount,
      generatedVehiclesCount,
      skippedExistingCount,
      skippedManualCount,
      skippedZeroValueCount,
    };
  }

  /**
   * PH-091 / PH-078: Aplica tabela oficial de vencimentos de SP para todos os dígitos (0 a 9)
   * marcando `source = 'OFFICIAL_PRESET'` e disparando geração automática idempotente quando
   * habilitada na configuração do tenant.
   */
  static async applyOfficialSpPreset(
    companyId: string,
    actorOrId: AuthenticatedPrincipal | { userId: string; name?: string } | string,
    referenceYear: number,
  ): Promise<{
    appliedCount: number;
    referenceYear: number;
    source: string;
    autoGenerateEnabled: boolean;
    generatedPayablesCount: number;
    generatedVehiclesCount: number;
    skippedExistingCount: number;
  }> {
    const year = assertYear(referenceYear);
    const schedule = OFFICIAL_SP_SCHEDULES[year];
    if (!schedule) {
      throw new VehicleTaxCalendarValidationError(
        `Calendário oficial de SP não homologado para o ano ${year}. Anos oficiais disponíveis: ${Object.keys(OFFICIAL_SP_SCHEDULES).join(', ')}`
      );
    }

    const actor = typeof actorOrId === 'string'
      ? { userId: actorOrId, name: 'Admin' }
      : actorOrId;

    return await UnitOfWork.run(companyId, async (context: any) => {
      const tx = context.getRawTransaction?.();
      if (!tx) throw new Error('Vehicle tax calendar persistence unavailable');
      const hasSource = await hasTaxCalendarSourceColumn(tx);
      const now = new Date().toISOString();

      let appliedCount = 0;
      for (let digit = 0; digit <= 9; digit++) {
        const ipvaData = schedule.ipva[digit];
        const licDueDate = schedule.licenciamento[digit];

        // 1. Cota Única
        const idUnica = randomUUID();
        if (hasSource) {
          await tx.execute(sql`
            INSERT INTO vehicle_tax_calendar
              (id, company_id, uf, reference_year, plate_last_digit, tax_type, installment, due_date, source, notes, created_by, created_at, updated_at)
            VALUES
              (${idUnica}, ${companyId}, 'SP', ${year}, ${digit}, 'IPVA_COTA_UNICA', 1, ${ipvaData.cotaUnica}, 'OFFICIAL_PRESET', ${`Cota única com desconto (${schedule.source})`}, ${actor.userId}, ${now}, ${now})
            ON CONFLICT (company_id, uf, reference_year, plate_last_digit, tax_type, installment)
            DO UPDATE SET due_date = EXCLUDED.due_date, source = 'OFFICIAL_PRESET', notes = EXCLUDED.notes, updated_at = EXCLUDED.updated_at
          `);
        } else {
          await tx.execute(sql`
            INSERT INTO vehicle_tax_calendar
              (id, company_id, uf, reference_year, plate_last_digit, tax_type, installment, due_date, notes, created_by, created_at, updated_at)
            VALUES
              (${idUnica}, ${companyId}, 'SP', ${year}, ${digit}, 'IPVA_COTA_UNICA', 1, ${ipvaData.cotaUnica}, ${`Cota única com desconto (${schedule.source})`}, ${actor.userId}, ${now}, ${now})
            ON CONFLICT (company_id, uf, reference_year, plate_last_digit, tax_type, installment)
            DO UPDATE SET due_date = EXCLUDED.due_date, notes = EXCLUDED.notes, updated_at = EXCLUDED.updated_at
          `);
        }
        appliedCount += 1;

        // 2. IPVA Parcelado (1 a 5)
        for (let m = 0; m < 5; m++) {
          const installmentNum = m + 1;
          const idParc = randomUUID();
          if (hasSource) {
            await tx.execute(sql`
              INSERT INTO vehicle_tax_calendar
                (id, company_id, uf, reference_year, plate_last_digit, tax_type, installment, due_date, source, notes, created_by, created_at, updated_at)
              VALUES
                (${idParc}, ${companyId}, 'SP', ${year}, ${digit}, 'IPVA_PARCELADO', ${installmentNum}, ${ipvaData.parcelas[m]}, 'OFFICIAL_PRESET', ${`Parcela ${installmentNum}/5 IPVA (${schedule.source})`}, ${actor.userId}, ${now}, ${now})
              ON CONFLICT (company_id, uf, reference_year, plate_last_digit, tax_type, installment)
              DO UPDATE SET due_date = EXCLUDED.due_date, source = 'OFFICIAL_PRESET', notes = EXCLUDED.notes, updated_at = EXCLUDED.updated_at
            `);
          } else {
            await tx.execute(sql`
              INSERT INTO vehicle_tax_calendar
                (id, company_id, uf, reference_year, plate_last_digit, tax_type, installment, due_date, notes, created_by, created_at, updated_at)
              VALUES
                (${idParc}, ${companyId}, 'SP', ${year}, ${digit}, 'IPVA_PARCELADO', ${installmentNum}, ${ipvaData.parcelas[m]}, ${`Parcela ${installmentNum}/5 IPVA (${schedule.source})`}, ${actor.userId}, ${now}, ${now})
              ON CONFLICT (company_id, uf, reference_year, plate_last_digit, tax_type, installment)
              DO UPDATE SET due_date = EXCLUDED.due_date, notes = EXCLUDED.notes, updated_at = EXCLUDED.updated_at
            `);
          }
          appliedCount += 1;
        }

        // 3. Licenciamento
        const idLic = randomUUID();
        if (hasSource) {
          await tx.execute(sql`
            INSERT INTO vehicle_tax_calendar
              (id, company_id, uf, reference_year, plate_last_digit, tax_type, installment, due_date, source, notes, created_by, created_at, updated_at)
            VALUES
              (${idLic}, ${companyId}, 'SP', ${year}, ${digit}, 'LICENCIAMENTO', 1, ${licDueDate}, 'OFFICIAL_PRESET', ${`Licenciamento obrigatório (${schedule.source})`}, ${actor.userId}, ${now}, ${now})
            ON CONFLICT (company_id, uf, reference_year, plate_last_digit, tax_type, installment)
            DO UPDATE SET due_date = EXCLUDED.due_date, source = 'OFFICIAL_PRESET', notes = EXCLUDED.notes, updated_at = EXCLUDED.updated_at
          `);
        } else {
          await tx.execute(sql`
            INSERT INTO vehicle_tax_calendar
              (id, company_id, uf, reference_year, plate_last_digit, tax_type, installment, due_date, notes, created_by, created_at, updated_at)
            VALUES
              (${idLic}, ${companyId}, 'SP', ${year}, ${digit}, 'LICENCIAMENTO', 1, ${licDueDate}, ${`Licenciamento obrigatório (${schedule.source})`}, ${actor.userId}, ${now}, ${now})
            ON CONFLICT (company_id, uf, reference_year, plate_last_digit, tax_type, installment)
            DO UPDATE SET due_date = EXCLUDED.due_date, notes = EXCLUDED.notes, updated_at = EXCLUDED.updated_at
          `);
        }
        appliedCount += 1;
      }

      const autoSummary = await VehicleTaxCalendarAuthority.autoGenerateOfficialTaxPayablesInTx(
        tx,
        context,
        companyId,
        actor,
        { uf: 'SP', referenceYear: year },
      );

      return {
        appliedCount,
        referenceYear: year,
        source: schedule.source,
        autoGenerateEnabled: autoSummary.autoGenerateEnabled,
        generatedPayablesCount: autoSummary.generatedPayablesCount,
        generatedVehiclesCount: autoSummary.generatedVehiclesCount,
        skippedExistingCount: autoSummary.skippedExistingCount,
      };
    });
  }

  /**
   * PH-091: Gera títulos em account_payables para o IPVA do veículo (confirmação explícita).
   * Trava com 409 se títulos ativos para aquele ano já existirem.
   */
  static async generatePayablesForVehicle(
    companyId: string,
    actor: AuthenticatedPrincipal | { userId: string; name?: string },
    input: {
      vehicleId: string;
      referenceYear: number;
      taxType: 'IPVA_COTA_UNICA' | 'IPVA_PARCELADO';
      totalAmount: number;
    },
  ): Promise<{ items: any[] }> {
    const vehicleId = String(input.vehicleId || '').trim();
    const referenceYear = assertYear(input.referenceYear);
    const taxType = assertTaxType(input.taxType);
    if (taxType === 'LICENCIAMENTO') {
      throw new VehicleTaxCalendarValidationError('Geração de títulos suportada apenas para IPVA (Cota Única ou Parcelado)');
    }
    const totalAmount = Number(input.totalAmount);
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      throw new VehicleTaxCalendarValidationError('Valor total do IPVA deve ser maior que zero');
    }

    return await UnitOfWork.run(companyId, async (context: any) => {
      await FinancialAuthorizationService.authorize(
        actor.userId,
        companyId,
        'PAYABLE_CREATE',
        context,
      );

      const tx = context.getRawTransaction?.();
      if (!tx) throw new Error('Vehicle tax calendar persistence unavailable');

      const vehicleRows = await tx
        .select()
        .from(vehicles)
        .where(and(eq(vehicles.companyId, companyId), eq(vehicles.id, vehicleId)))
        .limit(1);
      const vehicle = vehicleRows[0];
      if (!vehicle) {
        throw new Error('VEHICLE_NOT_FOUND');
      }

      const digit = plateLastDigit(vehicle.plate);
      if (digit === null) {
        throw new VehicleTaxCalendarValidationError(`Placa ${vehicle.plate} não possui dígito numérico para classificação`);
      }

      const uf = vehicle.registrationState ? String(vehicle.registrationState).trim().toUpperCase() : 'SP';
      const hasSource = await hasTaxCalendarSourceColumn(tx);
      const calendarEntries = await tx
        .select({
          dueDate: vehicleTaxCalendar.dueDate,
          ...(hasSource ? { source: vehicleTaxCalendar.source } : {}),
        })
        .from(vehicleTaxCalendar)
        .where(and(
          eq(vehicleTaxCalendar.companyId, companyId),
          eq(vehicleTaxCalendar.uf, uf),
          eq(vehicleTaxCalendar.referenceYear, referenceYear),
          eq(vehicleTaxCalendar.plateLastDigit, digit),
          eq(vehicleTaxCalendar.taxType, taxType),
        ))
        .orderBy(asc(vehicleTaxCalendar.installment));

      if (taxType === 'IPVA_COTA_UNICA' && calendarEntries.length === 0) {
        throw new VehicleTaxCalendarValidationError(`Nenhum vencimento de IPVA Cota Única cadastrado para ${uf} no ano ${referenceYear} (final ${digit})`);
      }

      if (taxType === 'IPVA_PARCELADO' && calendarEntries.length < 5) {
        throw new VehicleTaxCalendarValidationError(`Calendário incompleto: esperado 5 parcelas de IPVA para ${uf} no ano ${referenceYear} (final ${digit}), encontrado ${calendarEntries.length}`);
      }

      const result = await insertTaxIpvaPayablesInTx(tx, companyId, {
        vehicle,
        referenceYear,
        taxType,
        totalAmount,
        calendarEntries,
      });

      if (result.skippedDuplicate) {
        throw new Error('DUPLICATE_TAX_PAYABLES');
      }

      return { items: result.items };
    });
  }
}
