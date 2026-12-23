import { ITransactionContext } from './ITransactionContext';
import {
  FinancialTransactionRepository,
  AccountReceivableRepository,
  AccountPayableRepository,
  VehicleRepository,
  KmRecordRepository,
} from '../../persistence/repositories/localRepositories';
import { AccountingRegime, TransactionType, OriginType, ObligationStatus, VehicleStatus } from '../../types/enums';
import { AccountPayable, AccountReceivable, FinancialTransaction, KmRecord, Vehicle } from '../../types/entities';
import { VehicleProfitabilityReport } from '../../types/reports';
import { roundCurrency } from '../../shared/utils/currency';

const dateKey = (value?: string): string => (value || '').slice(0, 10);

const isDepositText = (desc?: string, origin?: string): boolean => {
  const text = (desc || '').toLowerCase();
  return text.includes('caução') || text.includes('caucao') || origin === OriginType.SECURITY_DEPOSIT;
};

export function computeKmTraveledInPeriod(
  records: KmRecord[],
  companyId: string,
  vehicleId: string,
  periodStart: string,
  periodEnd: string
): number {
  const inPeriod = records
    .filter((record) => {
      if (record.companyId !== companyId || record.vehicleId !== vehicleId) return false;
      const value = Number(record.kmValue);
      if (!Number.isFinite(value) || value < 0) return false;
      const day = dateKey(record.recordDate);
      return day >= periodStart && day <= periodEnd;
    })
    .sort((a, b) => {
      const dayDiff = dateKey(a.recordDate).localeCompare(dateKey(b.recordDate));
      if (dayDiff !== 0) return dayDiff;
      const createdDiff = String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      if (createdDiff !== 0) return createdDiff;
      const kmDiff = Number(a.kmValue) - Number(b.kmValue);
      if (kmDiff !== 0) return kmDiff;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

  if (inPeriod.length < 2) return 0;

  const firstKm = Number(inPeriod[0].kmValue);
  const lastKm = Number(inPeriod[inPeriod.length - 1].kmValue);
  const delta = lastKm - firstKm;
  return delta > 0 ? Math.round(delta * 1000) / 1000 : 0;
}

function groupByVehicleId<T extends { companyId: string; vehicleId?: string | null }>(
  items: T[],
  companyId: string
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    if (item.companyId !== companyId || !item.vehicleId) continue;
    const list = map.get(item.vehicleId);
    if (list) list.push(item);
    else map.set(item.vehicleId, [item]);
  }
  return map;
}

function buildVehicleProfitabilityReport(params: {
  companyId: string;
  vehicleId: string;
  vehicle: Vehicle | null;
  periodStart: string;
  periodEnd: string;
  regime: AccountingRegime;
  transactions: FinancialTransaction[];
  payables: AccountPayable[];
  receivables: AccountReceivable[];
  kmRecords: KmRecord[];
}): VehicleProfitabilityReport {
  const {
    companyId,
    vehicleId,
    vehicle,
    periodStart,
    periodEnd,
    regime,
    transactions,
    payables,
    receivables,
    kmRecords,
  } = params;

  let rentalIncome = 0;
  let kmExcessIncome = 0;
  let finesReimbursedIncome = 0;
  const otherIncome = 0;

  let maintenanceExpense = 0;
  let insuranceExpense = 0;
  let trackerExpense = 0;
  let documentationExpense = 0;
  let finesCompanyExpense = 0;
  let financingExpense = 0;
  let otherExpense = 0;

  const scopedTx = transactions.filter((t) => t.companyId === companyId && t.vehicleId === vehicleId);
  const scopedPayables = payables.filter((p) => p.companyId === companyId && p.vehicleId === vehicleId);
  const scopedReceivables = receivables.filter((r) => r.companyId === companyId && r.vehicleId === vehicleId);

  if (regime === AccountingRegime.CASH) {
    const payMap = new Map(scopedPayables.map((p) => [p.id, p]));
    const recMap = new Map(scopedReceivables.map((r) => [r.id, r]));

    const periodTx = scopedTx.filter(
      (t) =>
        !t.isReversed &&
        dateKey(t.transactionDate) >= periodStart &&
        dateKey(t.transactionDate) <= periodEnd &&
        t.type !== TransactionType.TRANSFER &&
        t.type !== TransactionType.REVERSAL &&
        !isDepositText(t.description)
    );

    for (const t of periodTx) {
      const amount = Number(t.amount || 0);
      if (t.type === TransactionType.INCOME) {
        const recOrigin = t.receivableId ? recMap.get(t.receivableId)?.originType : undefined;

        if (recOrigin === OriginType.KM_EXCESS || t.description.toLowerCase().includes('excesso km')) {
          kmExcessIncome += amount;
        } else if (recOrigin === OriginType.TRAFFIC_TICKET_DRIVER || t.description.toLowerCase().includes('reembolso de multa')) {
          finesReimbursedIncome += amount;
        } else {
          rentalIncome += amount;
        }
      } else if (t.type === TransactionType.EXPENSE) {
        const payOrigin = t.payableId ? payMap.get(t.payableId)?.originType : undefined;
        const desc = t.description.toLowerCase();

        if (payOrigin === OriginType.MAINTENANCE || desc.includes('manutenção') || desc.includes('manutencao') || desc.includes('pneus') || desc.includes('óleo') || desc.includes('retífica')) {
          maintenanceExpense += amount;
        } else if (payOrigin === OriginType.INSURANCE || desc.includes('seguro')) {
          insuranceExpense += amount;
        } else if (payOrigin === OriginType.TRACKER || desc.includes('rastreador')) {
          trackerExpense += amount;
        } else if (payOrigin === OriginType.DOCUMENTATION || desc.includes('ipva') || desc.includes('licenciamento') || desc.includes('documentação')) {
          documentationExpense += amount;
        } else if (payOrigin === OriginType.TRAFFIC_TICKET_COMPANY || payOrigin === OriginType.TRAFFIC_TICKET_NIC || desc.includes('multa')) {
          finesCompanyExpense += amount;
        } else if (payOrigin === OriginType.FINANCING || desc.includes('financiamento')) {
          financingExpense += amount;
        } else {
          otherExpense += amount;
        }
      }
    }
  } else {
    const periodRec = scopedReceivables.filter(
      (r) =>
        r.status !== ObligationStatus.CANCELLED &&
        dateKey(r.competenceDate) >= periodStart &&
        dateKey(r.competenceDate) <= periodEnd &&
        !isDepositText(r.description, r.originType)
    );

    for (const r of periodRec) {
      const amount = Number(r.originalAmount || 0);
      if (r.originType === OriginType.KM_EXCESS) {
        kmExcessIncome += amount;
      } else if (r.originType === OriginType.TRAFFIC_TICKET_DRIVER) {
        finesReimbursedIncome += amount;
      } else {
        rentalIncome += amount;
      }
    }

    const periodPay = scopedPayables.filter(
      (p) =>
        p.status !== ObligationStatus.CANCELLED &&
        dateKey(p.competenceDate) >= periodStart &&
        dateKey(p.competenceDate) <= periodEnd &&
        !isDepositText(p.description, p.originType)
    );

    for (const p of periodPay) {
      const amount = Number(p.originalAmount || 0);
      if (p.originType === OriginType.MAINTENANCE) {
        maintenanceExpense += amount;
      } else if (p.originType === OriginType.INSURANCE) {
        insuranceExpense += amount;
      } else if (p.originType === OriginType.TRACKER) {
        trackerExpense += amount;
      } else if (p.originType === OriginType.DOCUMENTATION) {
        documentationExpense += amount;
      } else if (p.originType === OriginType.TRAFFIC_TICKET_COMPANY || p.originType === OriginType.TRAFFIC_TICKET_NIC) {
        finesCompanyExpense += amount;
      } else if (p.originType === OriginType.FINANCING) {
        financingExpense += amount;
      } else {
        otherExpense += amount;
      }
    }
  }

  const totalIncome = roundCurrency(rentalIncome + kmExcessIncome + finesReimbursedIncome + otherIncome);
  const totalExpense = roundCurrency(
    maintenanceExpense +
      insuranceExpense +
      trackerExpense +
      documentationExpense +
      finesCompanyExpense +
      financingExpense +
      otherExpense
  );

  const netProfit = roundCurrency(totalIncome - totalExpense);
  const profitMarginPercentage = totalIncome > 0 ? roundCurrency((netProfit / totalIncome) * 100) : 0;
  const kmTraveledPeriod = computeKmTraveledInPeriod(kmRecords, companyId, vehicleId, periodStart, periodEnd);
  const revenuePerKm = kmTraveledPeriod > 0 ? roundCurrency(totalIncome / kmTraveledPeriod) : 0;
  const costPerKm = kmTraveledPeriod > 0 ? roundCurrency(totalExpense / kmTraveledPeriod) : 0;

  return {
    vehicleId,
    plate: vehicle?.plate || '',
    model: vehicle?.model || '',
    brand: vehicle?.brand || '',
    status: vehicle?.status || '',
    regime,
    periodStart,
    periodEnd,
    kmTraveledPeriod,
    rentalIncome: roundCurrency(rentalIncome),
    kmExcessIncome: roundCurrency(kmExcessIncome),
    finesReimbursedIncome: roundCurrency(finesReimbursedIncome),
    otherIncome: roundCurrency(otherIncome),
    totalIncome,
    grossRevenue: totalIncome,
    maintenanceExpense: roundCurrency(maintenanceExpense),
    insuranceExpense: roundCurrency(insuranceExpense),
    trackerExpense: roundCurrency(trackerExpense),
    documentationExpense: roundCurrency(documentationExpense),
    finesCompanyExpense: roundCurrency(finesCompanyExpense),
    financingExpense: roundCurrency(financingExpense),
    depreciationExpense: 0,
    otherExpense: roundCurrency(otherExpense),
    totalExpense,
    totalExpenses: totalExpense,
    netProfit,
    profitMarginPercentage,
    marginPercentage: profitMarginPercentage,
    costPerKm,
    revenuePerKm,
  };
}

export class ProfitabilityService {
  private static txRepo = new FinancialTransactionRepository();
  private static recRepo = new AccountReceivableRepository();
  private static payRepo = new AccountPayableRepository();
  private static vehicleRepo = new VehicleRepository();
  private static kmRepo = new KmRecordRepository();

  public static async getVehicleProfitability(
    companyId: string,
    vehicleId: string,
    periodStart: string,
    periodEnd: string,
    regime: AccountingRegime = AccountingRegime.CASH,
    txContext?: ITransactionContext
  ): Promise<VehicleProfitabilityReport> {
    if (regime !== AccountingRegime.CASH && regime !== AccountingRegime.ACCRUAL) {
      throw new Error('Unsupported accounting regime');
    }

    const vehicleRepo = txContext?.getVehicleRepo?.();
    const vehicle = txContext
      ? (vehicleRepo?.findByIdForCompany ? await vehicleRepo.findByIdForCompany(companyId, vehicleId) : null)
      : await this.vehicleRepo.findByIdForCompany(vehicleId, companyId);

    const kmRepo = txContext?.getKmRecordRepo?.();
    const kmRecords = txContext
      ? (kmRepo?.findByVehicleIdForCompany ? await kmRepo.findByVehicleIdForCompany(companyId, vehicleId) : [])
      : await this.kmRepo.findByVehicleIdForCompany(companyId, vehicleId);

    const [transactions, payables, receivables] = await Promise.all([
      txContext
        ? txContext.getTransactionRepo().findAll()
        : this.txRepo.findByVehicleIdForCompany(companyId, vehicleId),
      txContext
        ? txContext.getPayableRepo().findAll()
        : this.payRepo.findByVehicleIdForCompany(companyId, vehicleId),
      txContext
        ? txContext.getReceivableRepo().findAll()
        : this.recRepo.findByVehicleIdForCompany(companyId, vehicleId),
    ]);

    return buildVehicleProfitabilityReport({
      companyId,
      vehicleId,
      vehicle,
      periodStart,
      periodEnd,
      regime,
      transactions,
      payables,
      receivables,
      kmRecords,
    });
  }

  public static async getFleetProfitability(
    companyId: string,
    periodStart: string,
    periodEnd: string,
    regime: AccountingRegime = AccountingRegime.CASH,
    txContext?: ITransactionContext
  ): Promise<VehicleProfitabilityReport[]> {
    if (regime !== AccountingRegime.CASH && regime !== AccountingRegime.ACCRUAL) {
      throw new Error('Unsupported accounting regime');
    }

    const vehicleRepo = txContext?.getVehicleRepo?.();
    const rawVehicles = txContext
      ? (vehicleRepo?.findAllByCompany ? await vehicleRepo.findAllByCompany(companyId) : [])
      : await this.vehicleRepo.findAllForCompany(companyId);
    const vehicles = rawVehicles.filter((v) => v.companyId === companyId);

    const [transactions, payables, receivables] = await Promise.all([
      txContext
        ? txContext.getTransactionRepo().findAll({ companyId })
        : this.txRepo.findAllForCompany(companyId),
      txContext
        ? txContext.getPayableRepo().findAll({ companyId })
        : this.payRepo.findAllForCompany(companyId),
      txContext
        ? txContext.getReceivableRepo().findAll({ companyId })
        : this.recRepo.findAllForCompany(companyId),
    ]);

    const kmRepo = txContext?.getKmRecordRepo?.();
    let kmRecords: KmRecord[] = [];
    if (txContext) {
      if (kmRepo?.findAllByCompany) {
        kmRecords = await kmRepo.findAllByCompany(companyId);
      } else if (kmRepo?.findByVehicleIdForCompany) {
        const perVehicle = await Promise.all(
          vehicles.map((v) => kmRepo.findByVehicleIdForCompany(companyId, v.id))
        );
        kmRecords = perVehicle.flat();
      }
    } else {
      kmRecords = await this.kmRepo.findAllByCompany(companyId);
    }

    const txByVehicle = groupByVehicleId(transactions, companyId);
    const payByVehicle = groupByVehicleId(payables, companyId);
    const recByVehicle = groupByVehicleId(receivables, companyId);
    const kmByVehicle = groupByVehicleId(kmRecords, companyId);

    const reports: VehicleProfitabilityReport[] = [];
    for (const vehicle of vehicles) {
      const report = buildVehicleProfitabilityReport({
        companyId,
        vehicleId: vehicle.id,
        vehicle,
        periodStart,
        periodEnd,
        regime,
        transactions: txByVehicle.get(vehicle.id) || [],
        payables: payByVehicle.get(vehicle.id) || [],
        receivables: recByVehicle.get(vehicle.id) || [],
        kmRecords: kmByVehicle.get(vehicle.id) || [],
      });
      const isOperationalVehicle = !vehicle.isArchived && vehicle.status !== VehicleStatus.SOLD;
      const hasPeriodActivity = report.totalIncome !== 0 || report.totalExpense !== 0 || report.kmTraveledPeriod > 0;
      if (isOperationalVehicle || hasPeriodActivity) {
        reports.push(report);
      }
    }

    return reports.sort((a, b) => {
      if (b.netProfit !== a.netProfit) return b.netProfit - a.netProfit;
      if (b.totalIncome !== a.totalIncome) return b.totalIncome - a.totalIncome;
      return a.plate.localeCompare(b.plate);
    });
  }
}
