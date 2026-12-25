import React from 'react';
import { AccountingRegime } from '../../types/enums';
import type { DREReport } from '../../types/reports';
import { Card } from '../ui/Card';
import { formatDateBR } from '../../shared/utils/date';

const formatBRL = (value: number) =>
  `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;

export function DREStatement({ report: dreReport }: { report: DREReport }) {
  const { regime, periodStart: startDate, periodEnd: endDate } = dreReport;
  const netProfit = dreReport.netProfit ?? dreReport.netIncome.amount;
  // Em Regime de Caixa, DREService não segrega despesas administrativas,
  // deduções nem resultado financeiro (todos permanecem 0). Ocultar essas linhas
  // zeradas evita repetir Resultado operacional == Resultado Líquido na tela.
  const showAccountingAdjustments =
    regime === AccountingRegime.ACCRUAL ||
    dreReport.operatingExpenses.amount !== 0 ||
    dreReport.deductions.amount !== 0 ||
    dreReport.financialResult.amount !== 0;

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex justify-between items-center border-b border-graphite-100 dark:border-graphite-800 pb-3">
        <h3 className="text-sm font-bold text-graphite-900 dark:text-graphite-100">
          {regime === AccountingRegime.CASH ? 'Resultado Gerencial — Caixa' : 'DRE Gerencial'}
        </h3>
        <span className="text-xs font-mono text-graphite-500">{formatDateBR(startDate)} a {formatDateBR(endDate)}</span>
      </div>

      <div className="space-y-2 text-xs">
        <div className="flex justify-between items-center p-3 bg-success-bg rounded-lg font-bold text-graphite-900 dark:text-graphite-100">
          <span>(+) Receita operacional bruta</span>
          <span className="text-success-text font-mono tabular-nums text-sm">{formatBRL(dreReport.grossRevenue.amount)}</span>
        </div>

        <div className="p-3 bg-badge-navy-t1-bg rounded-lg space-y-1.5">
          <div className="flex justify-between items-center font-bold text-graphite-900 dark:text-graphite-100">
            <span>(-) Custos e despesas dos lançamentos</span>
            <span className="text-badge-navy-t1-text font-mono tabular-nums text-sm">{formatBRL(dreReport.directCosts.amount)}</span>
          </div>
          <div className="pl-4 space-y-1 text-[11px] text-graphite-600 dark:text-graphite-400 border-l-2 border-badge-navy-t1-border dark:border-badge-navy-t1-border">
            <div className="flex justify-between"><span>Manutenções & Peças:</span><span className="font-mono">{formatBRL(dreReport.breakdown?.maintenanceCosts || 0)}</span></div>
            <div className="flex justify-between"><span>Seguros da Frota:</span><span className="font-mono">{formatBRL(dreReport.breakdown?.insuranceCosts || 0)}</span></div>
            <div className="flex justify-between"><span>Rastreamento:</span><span className="font-mono">{formatBRL(dreReport.breakdown?.trackerCosts || 0)}</span></div>
            <div className="flex justify-between"><span>Multas de Trânsito:</span><span className="font-mono">{formatBRL(dreReport.breakdown?.trafficTicketCosts || 0)}</span></div>
            <div className="flex justify-between"><span>Outros custos e despesas:</span><span className="font-mono">{formatBRL(dreReport.breakdown?.otherCosts || 0)}</span></div>
          </div>
        </div>

        {showAccountingAdjustments && (
          <>
            <div className="flex justify-between text-xs text-graphite-600 dark:text-graphite-400">
              <span>(-) Despesas operacionais adicionais</span>
              <span className="font-mono">{formatBRL(dreReport.operatingExpenses.amount)}</span>
            </div>
            <div className="flex justify-between text-xs text-graphite-600 dark:text-graphite-400">
              <span>(-) Deduções da receita</span>
              <span className="font-mono">{formatBRL(dreReport.deductions.amount)}</span>
            </div>
            <div className="flex justify-between font-bold text-graphite-900 dark:text-graphite-100">
              <span>(=) Resultado operacional</span>
              <span className="font-mono">{formatBRL(dreReport.operatingProfit.amount)}</span>
            </div>
            <div className="flex justify-between text-xs text-graphite-600 dark:text-graphite-400">
              <span>(+/-) Resultado financeiro</span>
              <span className="font-mono">{formatBRL(dreReport.financialResult.amount)}</span>
            </div>
          </>
        )}

        <div className="flex justify-between items-center p-4 bg-graphite-900 text-white rounded-xl font-black text-sm mt-4 shadow-md">
          <span>(=) Resultado Líquido do Período</span>
          <span className={`font-mono tabular-nums text-base ${netProfit >= 0 ? 'text-success-text' : 'text-error-text'}`}>
            {formatBRL(netProfit)}
          </span>
        </div>
      </div>
    </Card>
  );
}
