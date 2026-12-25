import { markBusinessError, readErrorResponse } from './apiErrorPresentation';
import { AccountingRegime } from '../types/enums';
import { CashFlowReport, DREReport, VehicleProfitabilityReport } from '../types/reports';

export class FinanceReportingApiError extends Error {
  constructor(public readonly status: number, message: string, exibivel: boolean) {
    super(message);
    this.name = 'FinanceReportingApiError';
    markBusinessError(this, exibivel);
  }
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid finance reporting response');
  }
  return value as JsonRecord;
}

function finite(value: unknown): boolean {
  return Number.isFinite(Number(value));
}

function validateDREReport(value: unknown): DREReport {
  const report = asRecord(value);
  const grossRevenue = asRecord(report.grossRevenue);
  const directCosts = asRecord(report.directCosts);
  const netIncome = asRecord(report.netIncome);
  if (
    typeof report.periodStart !== 'string' ||
    typeof report.periodEnd !== 'string' ||
    typeof report.regime !== 'string' ||
    !finite(grossRevenue.amount) ||
    !finite(directCosts.amount) ||
    !finite(netIncome.amount) ||
    !finite(report.netProfit)
  ) {
    throw new Error('Invalid DRE report payload');
  }
  return report as unknown as DREReport;
}

function validateVehicleProfitabilityReport(value: unknown): VehicleProfitabilityReport {
  const report = asRecord(value);
  const numericFields = [
    'kmTraveledPeriod',
    'rentalIncome', 'kmExcessIncome', 'finesReimbursedIncome', 'otherIncome',
    'totalIncome', 'grossRevenue', 'maintenanceExpense', 'insuranceExpense',
    'trackerExpense', 'documentationExpense', 'finesCompanyExpense',
    'financingExpense', 'depreciationExpense', 'otherExpense', 'totalExpense',
    'totalExpenses', 'netProfit', 'profitMarginPercentage', 'marginPercentage',
    'costPerKm', 'revenuePerKm',
  ];
  if (
    typeof report.vehicleId !== 'string' ||
    typeof report.periodStart !== 'string' ||
    typeof report.periodEnd !== 'string' ||
    typeof report.regime !== 'string' ||
    numericFields.some((field) => !finite(report[field]))
  ) {
    throw new Error('Invalid vehicle profitability payload');
  }
  return report as unknown as VehicleProfitabilityReport;
}

function validateCashFlowReport(value: unknown): CashFlowReport {
  const report = asRecord(value);
  if (
    typeof report.periodStart !== 'string' ||
    typeof report.periodEnd !== 'string' ||
    !finite(report.initialCashBalance) ||
    !finite(report.totalRealizedIncomes) ||
    !finite(report.totalRealizedExpenses) ||
    !finite(report.finalRealizedCashBalance) ||
    !Array.isArray(report.dailyFlows)
  ) {
    throw new Error('Invalid cash-flow report payload');
  }

  for (const rawDaily of report.dailyFlows) {
    const daily = asRecord(rawDaily);
    if (
      typeof daily.date !== 'string' ||
      !finite(daily.openingBalance) ||
      !finite(daily.realizedIncomes) ||
      !finite(daily.realizedExpenses) ||
      !finite(daily.realizedNet) ||
      !finite(daily.closingBalance) ||
      !finite(daily.predictedIncomes) ||
      !finite(daily.predictedExpenses) ||
      !finite(daily.predictedClosingBalance)
    ) {
      throw new Error('Invalid cash-flow daily payload');
    }
  }

  return report as unknown as CashFlowReport;
}

async function erroDaApi(response: Response, fallbackTecnico: string): Promise<FinanceReportingApiError> {
  // Fail closed: relatorio nunca cai para repositorio financeiro do navegador.
  const { message, exibivel } = await readErrorResponse(response, fallbackTecnico);
  return new FinanceReportingApiError(response.status, message, exibivel);
}

export class FinanceReportingClient {
  static async getDRE(
    periodStart: string,
    periodEnd: string,
    regime: AccountingRegime
  ): Promise<DREReport> {
    const params = new URLSearchParams({ start: periodStart, end: periodEnd, regime });
    const response = await fetch(`/api/finance/reports/dre?${params.toString()}`, {
      method: 'GET',
      credentials: 'include',
    });

    if (!response.ok) {
      throw await erroDaApi(response, `DRE report request failed (${response.status})`);
    }

    const payload = asRecord(await response.json());
    return validateDREReport(payload.report);
  }

  static async getVehicleProfitability(
    vehicleId: string,
    periodStart: string,
    periodEnd: string,
    regime: AccountingRegime
  ): Promise<VehicleProfitabilityReport> {
    const params = new URLSearchParams({ vehicleId, start: periodStart, end: periodEnd, regime });
    const response = await fetch(`/api/finance/reports/vehicle-profitability?${params.toString()}`, {
      method: 'GET',
      credentials: 'include',
    });

    if (!response.ok) {
      throw await erroDaApi(response, `Vehicle profitability request failed (${response.status})`);
    }

    const payload = asRecord(await response.json());
    return validateVehicleProfitabilityReport(payload.report);
  }

  static async getFleetProfitability(
    periodStart: string,
    periodEnd: string,
    regime: AccountingRegime
  ): Promise<VehicleProfitabilityReport[]> {
    const params = new URLSearchParams({ start: periodStart, end: periodEnd, regime });
    const response = await fetch(`/api/finance/reports/fleet-profitability?${params.toString()}`, {
      method: 'GET',
      credentials: 'include',
    });

    if (!response.ok) {
      throw await erroDaApi(response, `Fleet profitability request failed (${response.status})`);
    }

    const payload = asRecord(await response.json());
    if (!Array.isArray(payload.items)) {
      throw new Error('Invalid fleet profitability payload');
    }
    return payload.items.map((item) => validateVehicleProfitabilityReport(item));
  }

  static async getCashFlow(periodStart: string, periodEnd: string): Promise<CashFlowReport> {
    const params = new URLSearchParams({ start: periodStart, end: periodEnd });
    const response = await fetch(`/api/finance/reports/cash-flow?${params.toString()}`, {
      method: 'GET',
      credentials: 'include',
    });

    if (!response.ok) {
      throw await erroDaApi(response, `Cash-flow report request failed (${response.status})`);
    }

    const payload = asRecord(await response.json());
    return validateCashFlowReport(payload.report);
  }
}
