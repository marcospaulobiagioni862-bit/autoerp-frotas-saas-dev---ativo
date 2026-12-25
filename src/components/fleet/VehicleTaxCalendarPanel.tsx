import { messageForUser } from '../../api/apiErrorPresentation';
import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, AlertTriangle, CheckCircle2, Coins, AlertCircle, CheckCircle } from 'lucide-react';
import {
  VehicleTaxCalendarClient,
  VEHICLE_TAX_TYPE_LABELS,
  type VehicleTaxSchedule,
} from '../../api/vehicleTaxCalendarClient';
import { CurrencyInput } from '../ui/CurrencyInput';
import { Button } from '../ui/Button';
import { todayCivilDate } from '../../shared/utils/civilDate';
import { formatCurrencyBRL } from '../../shared/utils/currency';

interface Props {
  plate: string;
  uf: string;
  vehicleId?: string;
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('pt-BR');
}

/**
 * PH-074. Vencimentos de IPVA e licenciamento do veículo, pelo último dígito da placa.
 *
 * O painel só mostra o que foi CADASTRADO no calendário do ano. Quando não há
 * calendário, ele diz isso em vez de inventar data — vencimento de imposto errado
 * vira multa, e um campo vazio é honesto enquanto uma data chutada não é.
 */
export function VehicleTaxCalendarPanel({ plate, uf, vehicleId }: Props): React.ReactElement {
  const currentYear = Number(todayCivilDate().slice(0, 4));
  const [year, setYear] = useState(currentYear);
  const [schedule, setSchedule] = useState<VehicleTaxSchedule | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [taxMode, setTaxMode] = useState<'IPVA_COTA_UNICA' | 'IPVA_PARCELADO'>('IPVA_COTA_UNICA');
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [generating, setGenerating] = useState(false);
  const [generateMessage, setGenerateMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setGenerateMessage(null);
    VehicleTaxCalendarClient.forVehicle(plate, uf, year, vehicleId)
      .then((result) => { if (!cancelled) setSchedule(result); })
      .catch(() => { if (!cancelled) setError('Não foi possível carregar o calendário agora.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [plate, uf, year, vehicleId]);

  const hoje = useMemo(() => todayCivilDate(), []);

  const hasIpvaCalendar = useMemo(() => {
    if (!schedule?.entries) return false;
    return schedule.entries.some((e) => e.taxType.startsWith('IPVA'));
  }, [schedule]);

  const generatedPayablesCount = Number(schedule?.generatedPayablesCount || 0);
  const generatedPayablesTotal = Number(schedule?.generatedPayablesTotal || 0);
  const hasManualIpva = useMemo(
    () => Boolean(schedule?.entries?.some((e) => e.taxType.startsWith('IPVA') && e.source !== 'OFFICIAL_PRESET')),
    [schedule],
  );

  const handleGeneratePayables = async () => {
    if (!vehicleId) return;
    if (totalAmount <= 0) {
      setGenerateMessage({ type: 'error', text: 'Informe o valor total do IPVA.' });
      return;
    }
    setGenerating(true);
    setGenerateMessage(null);
    try {
      const res = await VehicleTaxCalendarClient.generatePayables(vehicleId, {
        referenceYear: year,
        taxType: taxMode,
        totalAmount,
      });
      setGenerateMessage({
        type: 'success',
        text: `${res.items.length} título(s) de IPVA gerado(s) com sucesso no Contas a Pagar!`,
      });
      setTotalAmount(0);
      const refreshed = await VehicleTaxCalendarClient.forVehicle(plate, uf, year, vehicleId);
      setSchedule(refreshed);
    } catch (err) {
      // Texto tecnico lido APENAS para classificar (o cliente embute o status
      // HTTP na mensagem). Nunca vai a tela: o que o usuario le sai do
      // messageForUser abaixo. PH-138.
      const tecnico = err instanceof Error ? err.message : '';
      if (tecnico.includes('409') || tecnico.toLowerCase().includes('já existem')) {
        setGenerateMessage({
          type: 'info',
          text: 'Já existem contas a pagar de IPVA geradas para este veículo neste ano.',
        });
      } else {
        setGenerateMessage({ type: 'error', text: messageForUser(err, 'Erro ao gerar títulos de IPVA.') });
      }
    } finally {
      setGenerating(false);
    }
  };

  if (loading) return <p className="text-xs text-graphite-500">Carregando calendário...</p>;
  if (error) return <p className="text-xs text-error-text">{error}</p>;

  if (!uf) {
    return (
      <p className="text-xs text-graphite-500">
        Informe a <strong>UF de emplacamento</strong> no cadastro do veículo para ver os vencimentos.
      </p>
    );
  }

  if (schedule && schedule.plateLastDigit === null) {
    return (
      <p className="text-xs text-graphite-500">
        A placa <strong>{plate}</strong> não tem dígito numérico, então não dá para classificá-la no calendário.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-graphite-600 dark:text-graphite-300">
          <CalendarClock className="w-4 h-4" />
          <span>
            Final de placa <strong>{schedule?.plateLastDigit}</strong> • {uf}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {[currentYear - 1, currentYear, currentYear + 1].map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setYear(option)}
              className={`px-2 py-1 rounded-md text-[11px] font-medium ${option === year ? 'bg-action-primary text-on-action-primary' : 'border border-graphite-200 text-graphite-600 dark:border-graphite-800'}`}
            >
              {option}
            </button>
          ))}
        </div>
      </div>

      {schedule && schedule.entries.length === 0 ? (
        <div className="rounded-lg border border-warning-border bg-warning-bg p-3 text-xs text-warning-text">
          Nenhum calendário cadastrado para {uf} em {year}. Cadastre as datas oficiais da Sefaz em
          <strong> Administração → Calendário de IPVA e Licenciamento</strong> e os vencimentos aparecem aqui
          automaticamente para todos os veículos.
        </div>
      ) : (
        <ul className="space-y-1.5">
          {schedule?.entries.map((entry) => {
            const vencido = entry.dueDate < hoje;
            const isOfficial = entry.source === 'OFFICIAL_PRESET';
            const isIpvaEntry = entry.taxType.startsWith('IPVA');
            const alreadyGenerated = isIpvaEntry && generatedPayablesCount > 0;
            return (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-graphite-200 dark:border-graphite-800 p-2.5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-xs font-semibold text-graphite-800 dark:text-graphite-200">
                      {VEHICLE_TAX_TYPE_LABELS[entry.taxType]}
                      {entry.taxType === 'IPVA_PARCELADO' ? ` — ${entry.installment}ª parcela` : ''}
                    </p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isOfficial
                          ? 'bg-info-bg text-info-text'
                          : 'bg-warning-bg text-warning-text'
                      }`}
                    >
                      {isOfficial ? 'Oficial (Preset)' : 'Digitado (Manual)'}
                    </span>
                    {alreadyGenerated && (
                      <span className="rounded-full bg-success-bg text-success-text px-2 py-0.5 text-[10px] font-semibold">
                        Já virou título
                      </span>
                    )}
                  </div>
                  {entry.notes && <p className="text-[11px] text-graphite-500 truncate">{entry.notes}</p>}
                </div>
                <span
                  className={`flex items-center gap-1 text-[11px] font-mono whitespace-nowrap ${vencido ? 'text-error-text' : 'text-success-icon'}`}
                >
                  {vencido ? <AlertTriangle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  {formatDate(entry.dueDate)}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {vehicleId && hasIpvaCalendar && generatedPayablesCount > 0 && (
        <div
          id="ipva-payables-generated-status"
          className="rounded-lg border border-success-border bg-success-bg p-3 text-xs text-success-text flex items-center gap-2"
        >
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>
            IPVA {year} já lançado no Contas a Pagar ({generatedPayablesCount} título(s) ativo(s), total {formatCurrencyBRL(generatedPayablesTotal)}).
          </span>
        </div>
      )}

      {vehicleId && hasIpvaCalendar && generatedPayablesCount === 0 && hasManualIpva && (
        <div
          id="ipva-manual-confirmation-notice"
          className="rounded-lg border border-warning-border bg-warning-bg p-3 text-xs text-warning-text flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Calendário digitado manualmente: exige confirmação explícita abaixo para gerar contas a pagar.
          </span>
        </div>
      )}

      {vehicleId && hasIpvaCalendar && (
        <div className="mt-4 p-3.5 border border-graphite-200 dark:border-graphite-800 rounded-xl bg-graphite-50/50 dark:bg-graphite-900/40 space-y-3">
          <div className="flex items-center gap-2">
            <Coins className="w-4 h-4 text-action-primary" />
            <h4 className="text-xs font-bold text-graphite-800 dark:text-graphite-200">
              Gerar no Contas a Pagar (IPVA {year})
            </h4>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-graphite-600 dark:text-graphite-300 mb-1">
                Modalidade de Pagamento
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTaxMode('IPVA_COTA_UNICA')}
                  className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-lg border transition-colors ${
                    taxMode === 'IPVA_COTA_UNICA'
                      ? 'bg-action-primary text-on-action-primary border-action-primary'
                      : 'bg-white dark:bg-graphite-800 border-graphite-200 dark:border-graphite-700 text-graphite-700 dark:text-graphite-300'
                  }`}
                >
                  Cota Única (À Vista)
                </button>
                <button
                  type="button"
                  onClick={() => setTaxMode('IPVA_PARCELADO')}
                  className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-lg border transition-colors ${
                    taxMode === 'IPVA_PARCELADO'
                      ? 'bg-action-primary text-on-action-primary border-action-primary'
                      : 'bg-white dark:bg-graphite-800 border-graphite-200 dark:border-graphite-700 text-graphite-700 dark:text-graphite-300'
                  }`}
                >
                  Parcelado (5x)
                </button>
              </div>
            </div>

            <div>
              <CurrencyInput
                label="Valor Total do IPVA (R$) *"
                value={totalAmount}
                onChangeValue={(val) => setTotalAmount(val)}
                placeholder="0,00"
              />
            </div>
          </div>

          {generateMessage && (
            <div
              className={`p-2.5 rounded-lg text-xs flex items-center gap-2 ${
                generateMessage.type === 'success'
                  ? 'border border-success-border bg-success-bg text-success-text'
                  : generateMessage.type === 'info'
                  ? 'border border-info-border bg-info-bg text-info-text'
                  : 'border border-error-border bg-error-bg text-error-text'
              }`}
            >
              {generateMessage.type === 'success' ? (
                <CheckCircle className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{generateMessage.text}</span>
            </div>
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={generating || totalAmount <= 0}
              onClick={() => { void handleGeneratePayables(); }}
            >
              {generating ? 'Gerando...' : `Gerar Título(s) de IPVA ${year}`}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
