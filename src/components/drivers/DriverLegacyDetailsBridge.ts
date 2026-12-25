import { ContractClient } from '../../api/contractClient';
import { DetailAuthorityClient } from '../../api/detailAuthorityClient';
import { DocumentClient } from '../../api/documentClient';
import { FinanceDepositClient } from '../../api/financeDepositClient';
import { FinanceObligationClient } from '../../api/financeObligationClient';
import { TrafficTicketClient } from '../../api/trafficTicketClient';
import type { CommunicationLog, DocumentRecord, Driver } from '../../types/entities';
import { DocumentStatus, DriverStatus, ObligationStatus } from '../../types/enums';
import { selectCurrentBlockingContract } from '../../domain/operations/fleetOperationalState';
import { DEFAULT_DOCUMENT_ALERT_SETTINGS, evaluateCnhCompliance, todayCivilDate } from '../../shared/utils/civilDate';

export interface DriverLegacyDetailedSummary {
  driver: Driver;
  currentVehicle?: any;
  currentContract?: any;
  contractHistory: any[];
  documents: DocumentRecord[];
  trafficTickets: any[];
  securityDeposits: any[];
  receivables: any[];
  historyLogs: any[];
  communicationLogs: CommunicationLog[];
  financialSummary: {
    totalPendingAmount: number;
    totalOverdueAmount: number;
    totalPaidAmount: number;
    overdueCount: number;
    financialStatus: 'EM_DIA' | 'ATENCAO' | 'EM_ATRASO' | 'BLOQUEADO_FINANCEIRO';
  };
  cnhAlert: {
    status: DocumentStatus;
    daysToExpiration: number;
    message: string;
  };
}

export function evaluateDriverCnhAlert(
  expirationDate: string,
  options?: { redDays?: number; yellowDays?: number; timeZone?: string; now?: Date }
): {
  status: DocumentStatus;
  daysToExpiration: number;
  message: string;
} {
  const result = evaluateCnhCompliance(expirationDate, options);
  let message = 'CNH Válida.';
  if (result.status === DocumentStatus.PENDING) {
    message = 'Data de validade não informada.';
  } else if (result.status === DocumentStatus.EXPIRED) {
    message = result.inGracePeriod
      ? `CNH Vencida (${result.graceDaysRemaining} dias de tolerância CTB).`
      : `CNH Vencida há ${Math.abs(result.daysToExpiration)} dias.`;
  } else if (result.status === DocumentStatus.EXPIRING_SOON) {
    message = `CNH Vence em ${result.daysToExpiration} dias.`;
  }
  return {
    status: result.status,
    daysToExpiration: result.daysToExpiration,
    message,
  };
}

function obligationBalance(item: any): number {
  const explicit = Number(item.balanceAmount);
  if (Number.isFinite(explicit)) return explicit;
  return Number(item.updatedAmount ?? item.originalAmount ?? 0) - Number(item.paidAmount ?? 0);
}

/**
 * Compatibility adapter for the existing Driver details UI. Every source in
 * this adapter is server-authoritative and fail-closed; there is deliberately
 * no localRepositories/IndexedDB/localStorage fallback.
 */
export class DriverLegacyDetailsBridge {
  async getSupplementalSummary(
    driver: Driver,
    alertOptions?: { redDays?: number; yellowDays?: number; timeZone?: string }
  ): Promise<DriverLegacyDetailedSummary> {
    const driverId = driver.id;
    const [contracts, trafficTickets, allReceivables, historyLogs, communicationLogs, loadedSettings] = await Promise.all([
      ContractClient.list(),
      TrafficTicketClient.list({ driverId }),
      FinanceObligationClient.listReceivables(),
      DetailAuthorityClient.listAudit('Driver', driverId),
      DetailAuthorityClient.listDriverCommunications(driverId),
      alertOptions?.redDays !== undefined && alertOptions?.yellowDays !== undefined
        ? Promise.resolve({ redDays: alertOptions.redDays, yellowDays: alertOptions.yellowDays })
        : DocumentClient.alertSettings().catch(() => DEFAULT_DOCUMENT_ALERT_SETTINGS),
    ]);
    const resolvedTimeZone = alertOptions?.timeZone || DocumentClient.timeZoneFor(loadedSettings);

    const contractHistory = contracts.filter((item) => item.driverId === driverId);
    const currentContract = driver.currentContractId
      ? contractHistory.find((item) => item.id === driver.currentContractId)
      : selectCurrentBlockingContract(contractHistory);
    const receivables = allReceivables.filter((item) => item.driverId === driverId);
    const securityDeposits = (await Promise.all(
      contractHistory.map((contract) => FinanceDepositClient.getByContract(contract.id))
    )).filter((item): item is NonNullable<typeof item> => item !== null);

    const today = todayCivilDate(resolvedTimeZone);
    const pendingReceivables = receivables.filter((item) =>
      item.status === ObligationStatus.PENDING ||
      item.status === ObligationStatus.PARTIALLY_PAID ||
      item.status === ObligationStatus.OVERDUE
    );
    const overdueReceivables = pendingReceivables.filter((item) =>
      String(item.dueDate).slice(0, 10) < today || item.status === ObligationStatus.OVERDUE
    );
    const totalPendingAmount = pendingReceivables.reduce((sum, item) => sum + obligationBalance(item), 0);
    const totalOverdueAmount = overdueReceivables.reduce((sum, item) => sum + obligationBalance(item), 0);
    const totalPaidAmount = receivables
      .filter((item) => item.status === ObligationStatus.PAID)
      .reduce((sum, item) => sum + Number(item.paidAmount ?? 0), 0);

    let financialStatus: DriverLegacyDetailedSummary['financialSummary']['financialStatus'] = 'EM_DIA';
    if (driver.status === DriverStatus.BLOCKED) financialStatus = 'BLOQUEADO_FINANCEIRO';
    else if (totalOverdueAmount > 0) financialStatus = 'EM_ATRASO';
    else if (totalPendingAmount > 0) financialStatus = 'ATENCAO';

    return {
      driver,
      currentVehicle: undefined,
      currentContract: currentContract || undefined,
      contractHistory,
      documents: [],
      trafficTickets,
      securityDeposits,
      receivables,
      historyLogs,
      communicationLogs,
      financialSummary: {
        totalPendingAmount,
        totalOverdueAmount,
        totalPaidAmount,
        overdueCount: overdueReceivables.length,
        financialStatus,
      },
      cnhAlert: evaluateDriverCnhAlert(driver.cnhExpiration, {
        redDays: loadedSettings.redDays,
        yellowDays: loadedSettings.yellowDays,
        timeZone: resolvedTimeZone,
      }),
    };
  }

  async addCommunicationLog(
    driver: Driver,
    logData: Omit<CommunicationLog, 'id' | 'dateTime' | 'companyId' | 'driverId'>
  ): Promise<CommunicationLog> {
    return await DetailAuthorityClient.createDriverCommunication(driver.id, {
      type: logData.type,
      message: logData.message,
    });
  }

  async updateCommunicationStatus(
    logId: string,
    status: 'DRAFT' | 'OPENED_IN_WHATSAPP' | 'MANUALLY_CONFIRMED_SENT'
  ): Promise<CommunicationLog> {
    if (status !== 'MANUALLY_CONFIRMED_SENT') {
      throw new Error('Transição de comunicação não autorizada nesta tela.');
    }
    return await DetailAuthorityClient.confirmCommunicationSent(logId);
  }
}