import { markBusinessError, readErrorResponse } from './apiErrorPresentation';
import { FinancialPeriod } from '../types/entities';
import { FinancialPeriodStatus } from '../types/enums';

export class FinancePeriodApiError extends Error {
  constructor(public readonly status: number, message: string, exibivel: boolean) {
    super(message);
    this.name = 'FinancePeriodApiError';
    markBusinessError(this, exibivel);
  }
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid financial period response');
  }
  return value as JsonRecord;
}

function optionalString(value: unknown): value is string | undefined | null {
  return value === undefined || value === null || typeof value === 'string';
}

function validatePeriod(value: unknown): FinancialPeriod {
  const period = asRecord(value);
  if (
    typeof period.id !== 'string' ||
    typeof period.companyId !== 'string' ||
    typeof period.startDate !== 'string' ||
    typeof period.endDate !== 'string' ||
    (period.status !== FinancialPeriodStatus.OPEN && period.status !== FinancialPeriodStatus.CLOSED) ||
    !optionalString(period.closedAt) ||
    !optionalString(period.closedBy) ||
    !optionalString(period.reopenedAt) ||
    !optionalString(period.reopenedBy) ||
    !optionalString(period.reopenReason) ||
    typeof period.createdAt !== 'string' ||
    typeof period.updatedAt !== 'string'
  ) {
    throw new Error('Invalid financial period payload');
  }
  return period as unknown as FinancialPeriod;
}

async function erroDaApi(response: Response, fallbackTecnico: string): Promise<FinancePeriodApiError> {
  // Administracao de periodo nunca cai para estado local do navegador.
  const { message, exibivel } = await readErrorResponse(response, fallbackTecnico);
  return new FinancePeriodApiError(response.status, message, exibivel);
}

export class FinancePeriodClient {
  static async list(): Promise<FinancialPeriod[]> {
    const response = await fetch('/api/finance/periods', {
      method: 'GET',
      credentials: 'include',
    });
    if (!response.ok) {
      throw await erroDaApi(response, `Financial periods request failed (${response.status})`);
    }

    const payload = asRecord(await response.json());
    if (!Array.isArray(payload.items)) throw new Error('Invalid financial periods list payload');
    return payload.items.map(validatePeriod);
  }

  static async close(startDate: string, endDate: string): Promise<FinancialPeriod> {
    const response = await fetch('/api/finance/periods/close', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate, endDate }),
    });
    if (!response.ok) {
      throw await erroDaApi(response, `Financial period close failed (${response.status})`);
    }

    const payload = asRecord(await response.json());
    return validatePeriod(payload.item);
  }

  static async reopen(periodId: string, reason: string): Promise<FinancialPeriod> {
    const response = await fetch(`/api/finance/periods/${encodeURIComponent(periodId)}/reopen`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!response.ok) {
      throw await erroDaApi(response, `Financial period reopen failed (${response.status})`);
    }

    const payload = asRecord(await response.json());
    return validatePeriod(payload.item);
  }
}
