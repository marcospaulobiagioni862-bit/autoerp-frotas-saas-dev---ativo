import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FinanceReportingClient } from '../../api/financeReportingClient';
import { messageForUser } from '../../api/apiErrorPresentation';
import { VehicleClient } from '../../api/vehicleClient';
import type { Vehicle } from '../../types/entities';
import { AccountingRegime } from '../../types/enums';
import type { DREReport, VehicleProfitabilityReport } from '../../types/reports';
import { PieChart, Calendar, Car } from 'lucide-react';
import { Card, Select, Skeleton } from '../ui';
import { DREStatement } from './DREStatement';
import { useAuth } from '../../hooks/useAuth';
import { VehicleProfitabilityBreakdown } from './VehicleProfitabilityBreakdown';
import {
  currentReportingMonthRange,
  currentReportingYearRange,
  lastReportingDaysRange,
} from '../../shared/utils/reportingPeriod';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const kmFormat = (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`;

export const DREReportView: React.FC = () => {
  const [regime, setRegime] = useState<AccountingRegime>(AccountingRegime.CASH);
  const defaultRange = currentReportingMonthRange();
  const [startDate, setStartDate] = useState(defaultRange.start);
  const [endDate, setEndDate] = useState(defaultRange.end);
  const [dreReport, setDreReport] = useState<DREReport | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [fleetReports, setFleetReports] = useState<VehicleProfitabilityReport[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [vehicleProfit, setVehicleProfit] = useState<VehicleProfitabilityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingVehicle, setLoadingVehicle] = useState(false);
  const [loadError, setLoadError] = useState('');
  const { user } = useAuth();
  const lastCompanyIdRef = useRef<string | undefined>(user?.companyId);

  const applyPreset = (preset: 'MONTH' | '30_DAYS' | 'YEAR') => {
    const next = preset === 'MONTH' ? currentReportingMonthRange() : preset === '30_DAYS' ? lastReportingDaysRange(30) : currentReportingYearRange();
    setStartDate(next.start);
    setEndDate(next.end);
  };

  useEffect(() => {
    let active = true;

    const loadSummaryReports = async () => {
      let switchingTenant = false;
      if (lastCompanyIdRef.current !== user?.companyId) {
        setDreReport(null);
        setVehicles([]);
        setFleetReports([]);
        setVehicleProfit(null);
        setSelectedVehicleId('');
        lastCompanyIdRef.current = user?.companyId;
        switchingTenant = true;
      }

      if (!user?.companyId) {
        setDreReport(null);
        setVehicles([]);
        setFleetReports([]);
        setVehicleProfit(null);
        setSelectedVehicleId('');
        setLoadError('');
        setLoading(false);
        return;
      }

      if (!startDate || !endDate || startDate > endDate) {
        setDreReport(null);
        setFleetReports([]);
        setVehicleProfit(null);
        setLoadError('Informe um período válido (data inicial até data final).');
        setLoading(false);
        return;
      }

      setLoading(true);
      setLoadError('');
      try {
        const [dre, vehicleList, fleetSummary] = await Promise.all([
          FinanceReportingClient.getDRE(startDate, endDate, regime),
          VehicleClient.list(),
          FinanceReportingClient.getFleetProfitability(startDate, endDate, regime),
        ]);

        if (!active) return;
        const candidateIds = new Set<string>([
          ...vehicleList.map((vehicle) => vehicle.id),
          ...fleetSummary.map((item) => item.vehicleId),
        ]);
        const defaultVehicleId = fleetSummary[0]?.vehicleId || vehicleList[0]?.id || '';
        setDreReport(dre);
        setVehicles(vehicleList);
        setFleetReports(fleetSummary);
        setSelectedVehicleId((current) => {
          if (switchingTenant) return defaultVehicleId;
          return current && candidateIds.has(current) ? current : defaultVehicleId;
        });
      } catch (error) {
        if (!active) return;
        console.error('Erro ao gerar DRE/Rentabilidade:', error);
        setDreReport(null);
        setVehicles([]);
        setFleetReports([]);
        setVehicleProfit(null);
        setSelectedVehicleId('');
        setLoadError(messageForUser(error, 'Não foi possível carregar os relatórios financeiros.'));
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadSummaryReports();
    return () => { active = false; };
  }, [regime, startDate, endDate, user?.companyId]);

  useEffect(() => {
    let active = true;

    const loadSelectedVehicle = async () => {
      if (!user?.companyId || !selectedVehicleId || !startDate || !endDate || startDate > endDate) {
        setVehicleProfit(null);
        setLoadingVehicle(false);
        return;
      }

      setLoadingVehicle(true);
      try {
        const profitability = await FinanceReportingClient.getVehicleProfitability(selectedVehicleId, startDate, endDate, regime);
        if (!active) return;
        setVehicleProfit(profitability);
      } catch (error) {
        if (!active) return;
        console.error('Erro ao gerar rentabilidade do veículo:', error);
        setVehicleProfit(null);
      } finally {
        if (active) setLoadingVehicle(false);
      }
    };

    void loadSelectedVehicle();
    return () => { active = false; };
  }, [regime, startDate, endDate, selectedVehicleId, user?.companyId]);

  const selectOptions = useMemo(() => {
    const byId = new Map<string, { value: string; label: string }>();
    for (const vehicle of vehicles) {
      byId.set(vehicle.id, { value: vehicle.id, label: `${vehicle.plate} • ${vehicle.brand} ${vehicle.model}` });
    }
    for (const item of fleetReports) {
      if (!byId.has(item.vehicleId)) {
        const title = [item.plate, `${item.brand} ${item.model}`.trim()].filter(Boolean).join(' • ') || item.vehicleId;
        byId.set(item.vehicleId, { value: item.vehicleId, label: title });
      }
    }
    return Array.from(byId.values());
  }, [vehicles, fleetReports]);

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-graphite-900 dark:text-graphite-100 flex items-center gap-2">
            <PieChart className="w-6 h-6 text-badge-navy-t1-text" />
            {regime === AccountingRegime.CASH ? 'Resultado Gerencial — Caixa' : 'DRE Gerencial'}
          </h2>
          <p className="text-xs text-graphite-500 mt-0.5">
            {regime === AccountingRegime.CASH
              ? 'Entradas e saídas efetivadas no período, comparativo da frota e detalhe por placa.'
              : 'Receitas e despesas por competência no período, comparativo da frota e detalhe por placa.'}
          </p>
        </div>

        <div className="flex items-center gap-1 bg-graphite-100 dark:bg-graphite-800 p-1 rounded-xl shrink-0">
          <button
            onClick={() => setRegime(AccountingRegime.CASH)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all focus:outline-none focus:ring-2 focus-visible:outline-focus-ring ${regime === AccountingRegime.CASH ? 'bg-action-primary text-on-action-primary shadow-2xs' : 'text-graphite-600 dark:text-graphite-400 hover:text-graphite-900 dark:hover:text-graphite-200'}`}
          >
            Regime de Caixa
          </button>
          <button
            onClick={() => setRegime(AccountingRegime.ACCRUAL)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all focus:outline-none focus:ring-2 focus-visible:outline-focus-ring ${regime === AccountingRegime.ACCRUAL ? 'bg-action-primary text-on-action-primary shadow-2xs' : 'text-graphite-600 dark:text-graphite-400 hover:text-graphite-900 dark:hover:text-graphite-200'}`}
          >
            Regime de Competência
          </button>
        </div>
      </div>

      <Card padding="sm">
        <div className="mb-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => applyPreset('MONTH')} className="rounded-lg border border-graphite-200 px-2.5 py-1.5 text-xs font-semibold hover:bg-graphite-50 dark:border-graphite-700 dark:hover:bg-graphite-800">Mês atual</button>
          <button type="button" onClick={() => applyPreset('30_DAYS')} className="rounded-lg border border-graphite-200 px-2.5 py-1.5 text-xs font-semibold hover:bg-graphite-50 dark:border-graphite-700 dark:hover:bg-graphite-800">Últimos 30 dias</button>
          <button type="button" onClick={() => applyPreset('YEAR')} className="rounded-lg border border-graphite-200 px-2.5 py-1.5 text-xs font-semibold hover:bg-graphite-50 dark:border-graphite-700 dark:hover:bg-graphite-800">Ano atual</button>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="font-semibold text-graphite-500">Personalizado</span>
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-graphite-400" />
            <span className="font-semibold text-graphite-700 dark:text-graphite-300">Período de Análise:</span>
          </div>
          <label className="flex items-center gap-2 text-graphite-500">
            De:
            <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="px-2.5 py-1 bg-graphite-50 dark:bg-graphite-800 border border-graphite-200 dark:border-graphite-700 rounded-lg focus:outline-none focus:ring-2 focus-visible:outline-focus-ring text-xs font-mono" />
          </label>
          <label className="flex items-center gap-2 text-graphite-500">
            Até:
            <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="px-2.5 py-1 bg-graphite-50 dark:bg-graphite-800 border border-graphite-200 dark:border-graphite-700 rounded-lg focus:outline-none focus:ring-2 focus-visible:outline-focus-ring text-xs font-mono" />
          </label>
        </div>
      </Card>

      {loading ? (
        <div className="p-6 space-y-4">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : loadError ? (
        <Card padding="md" className="border border-error-border">
          <p role="alert" className="text-sm text-error-icon">{loadError}</p>
        </Card>
      ) : dreReport ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <DREStatement report={dreReport} />

            <Card padding="md" className="space-y-4">
              <div className="flex items-center justify-between border-b border-graphite-100 dark:border-graphite-800 pb-3">
                <h3 className="text-sm font-bold text-graphite-900 dark:text-graphite-100 flex items-center gap-2">
                  <Car className="w-4 h-4 text-info-icon" /> Rentabilidade por Veículo
                </h3>
              </div>

              <div>
                <label className="block text-xs font-semibold text-graphite-600 dark:text-graphite-400 mb-1">Selecionar veículo:</label>
                <Select
                  value={selectedVehicleId}
                  onChange={(event) => setSelectedVehicleId(event.target.value)}
                  options={selectOptions}
                />
              </div>

              {loadingVehicle ? (
                <Skeleton className="h-40 w-full" />
              ) : vehicleProfit ? (
                <VehicleProfitabilityBreakdown report={vehicleProfit} />
              ) : (
                <p className="rounded-lg bg-graphite-50 p-3 text-xs text-graphite-500 dark:bg-graphite-800/50">Nenhum veículo disponível para o período selecionado.</p>
              )}
            </Card>
          </div>

          <Card padding="md" className="space-y-4 overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-graphite-100 dark:border-graphite-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-graphite-900 dark:text-graphite-100 flex items-center gap-2">
                  <Car className="w-4 h-4 text-info-icon" /> Comparativo da Frota
                </h3>
                <p className="text-xs text-graphite-500 mt-0.5">
                  Ordenado por lucro líquido no período. Selecione um veículo para ver o detalhamento acima.
                </p>
              </div>
              <span className="text-xs font-mono text-graphite-500 shrink-0">
                {fleetReports.length} veículo(s)
              </span>
            </div>

            {fleetReports.length === 0 ? (
              <p className="rounded-lg bg-graphite-50 p-3 text-xs text-graphite-500 dark:bg-graphite-800/50">
                Nenhum veículo com movimentação ou cadastro ativo para comparar neste período.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-xs">
                  <thead>
                    <tr className="border-b border-graphite-200 dark:border-graphite-800 text-graphite-500">
                      <th className="text-left py-2 pr-3">Veículo</th>
                      <th className="text-right py-2 px-3">KM no período</th>
                      <th className="text-right py-2 px-3">Receita</th>
                      <th className="text-right py-2 px-3">Custos</th>
                      <th className="text-right py-2 px-3">Lucro líquido</th>
                      <th className="text-right py-2 px-3">Margem</th>
                      <th className="text-right py-2 px-3">Receita/km</th>
                      <th className="text-right py-2 pl-3">Custo/km</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fleetReports.map((item) => {
                      const hasFinancialActivity = item.totalIncome !== 0 || item.totalExpense !== 0;
                      const hasKmBase = item.kmTraveledPeriod > 0;
                      const hasMarginBase = hasFinancialActivity && item.totalIncome > 0;
                      const isSelected = item.vehicleId === selectedVehicleId;
                      return (
                        <tr
                          key={item.vehicleId}
                          onClick={() => setSelectedVehicleId(item.vehicleId)}
                          className={`border-b border-graphite-100 dark:border-graphite-800/70 last:border-0 cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-info-bg/50 font-semibold'
                              : 'hover:bg-graphite-50 dark:hover:bg-graphite-800/40'
                          }`}
                        >
                          <td className="py-2.5 pr-3">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelectedVehicleId(item.vehicleId);
                              }}
                              aria-pressed={isSelected}
                              className="flex items-center gap-2 text-left focus:outline-none focus-visible:outline-focus-ring rounded"
                            >
                              <span className="font-mono font-bold text-graphite-900 dark:text-graphite-100">
                                {item.plate || item.vehicleId}
                              </span>
                              <span className="text-graphite-500 truncate max-w-[200px]">
                                {[item.brand, item.model].filter(Boolean).join(' ')}
                              </span>
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-graphite-700 dark:text-graphite-300">
                            {hasKmBase ? kmFormat(item.kmTraveledPeriod) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-success-icon">
                            {money(item.totalIncome)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-badge-navy-t1-text">
                            {money(item.totalExpense)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                            !hasFinancialActivity
                              ? 'text-graphite-500'
                              : item.netProfit >= 0
                                ? 'text-success-text'
                                : 'text-error-icon'
                          }`}>
                            {hasFinancialActivity ? money(item.netProfit) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-graphite-700 dark:text-graphite-300">
                            {hasMarginBase ? `${item.profitMarginPercentage.toFixed(1)}%` : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-graphite-700 dark:text-graphite-300">
                            {hasKmBase ? money(item.revenuePerKm) : 'Não calculável'}
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-graphite-700 dark:text-graphite-300">
                            {hasKmBase ? money(item.costPerKm) : 'Não calculável'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
};
