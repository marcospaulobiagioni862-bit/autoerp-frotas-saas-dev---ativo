import { eq, sql } from 'drizzle-orm';
import { tenantOperationalConfigs } from '../db/schema';
import { DocumentStatus } from '../types/enums';
import {
  DEFAULT_CIVIL_TIMEZONE,
  DEFAULT_DOCUMENT_ALERT_SETTINGS,
  evaluateCnhCompliance,
  type CnhEvaluationResult,
} from '../shared/utils/civilDate';

export { type CnhEvaluationResult };

export interface TenantCivilAlertConfig {
  redDays: number;
  yellowDays: number;
  timeZone: string;
}

export const DEFAULT_TENANT_CIVIL_ALERT_CONFIG: TenantCivilAlertConfig = {
  redDays: DEFAULT_DOCUMENT_ALERT_SETTINGS.redDays,
  yellowDays: DEFAULT_DOCUMENT_ALERT_SETTINGS.yellowDays,
  timeZone: DEFAULT_CIVIL_TIMEZONE,
};

function parseNonNegativeInt(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

export function tenantCivilAlertConfigFromRow(row?: Record<string, unknown> | null): TenantCivilAlertConfig {
  const rawTimeZone = row?.tenant_timezone ?? row?.timezone ?? row?.timeZone;
  const timeZone = typeof rawTimeZone === 'string' && rawTimeZone.trim()
    ? rawTimeZone.trim()
    : DEFAULT_CIVIL_TIMEZONE;
  const redDays = parseNonNegativeInt(
    row?.tenant_document_red_days ?? row?.document_red_days ?? row?.documentRedDays ?? row?.redDays,
    DEFAULT_DOCUMENT_ALERT_SETTINGS.redDays
  );
  const yellowDays = parseNonNegativeInt(
    row?.tenant_document_yellow_days ?? row?.document_yellow_days ?? row?.documentYellowDays ?? row?.yellowDays,
    DEFAULT_DOCUMENT_ALERT_SETTINGS.yellowDays
  );
  return {
    redDays,
    yellowDays: Math.max(yellowDays, redDays),
    timeZone,
  };
}

export async function loadTenantCivilAlertConfig(
  txOrContext: any,
  companyId: string
): Promise<TenantCivilAlertConfig> {
  if (!companyId || !txOrContext) return { ...DEFAULT_TENANT_CIVIL_ALERT_CONFIG };
  const rawTx = typeof txOrContext.getRawTransaction === 'function'
    ? txOrContext.getRawTransaction()
    : txOrContext;
  if (!rawTx) return { ...DEFAULT_TENANT_CIVIL_ALERT_CONFIG };

  if (typeof rawTx.select === 'function') {
    const rows = await rawTx
      .select({
        timeZone: tenantOperationalConfigs.timezone,
        redDays: tenantOperationalConfigs.documentRedDays,
        yellowDays: tenantOperationalConfigs.documentYellowDays,
      })
      .from(tenantOperationalConfigs)
      .where(eq(tenantOperationalConfigs.companyId, companyId))
      .limit(1);
    return tenantCivilAlertConfigFromRow(rows?.[0]);
  }

  if (typeof rawTx.execute === 'function') {
    const result = await rawTx.execute(sql`
      SELECT timezone, document_red_days, document_yellow_days
      FROM tenant_operational_configs
      WHERE company_id = ${companyId}
      LIMIT 1
    `);
    const row = Array.isArray(result?.rows)
      ? result.rows[0]
      : Array.isArray(result)
        ? result[0]
        : undefined;
    return tenantCivilAlertConfigFromRow(row);
  }

  return { ...DEFAULT_TENANT_CIVIL_ALERT_CONFIG };
}

export function evaluateCnhStatus(
  expiration?: string | null,
  options?: {
    now?: Date;
    timeZone?: string;
    yellowDays?: number;
    redDays?: number;
  }
): DocumentStatus {
  return evaluateCnhCompliance(expiration, options).status;
}

export function evaluateCnhStatusDetailed(
  expiration?: string | null,
  options?: {
    now?: Date;
    timeZone?: string;
    yellowDays?: number;
    redDays?: number;
  }
): CnhEvaluationResult {
  return evaluateCnhCompliance(expiration, options);
}
