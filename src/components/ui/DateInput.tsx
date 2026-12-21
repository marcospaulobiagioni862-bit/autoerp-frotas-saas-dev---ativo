import React from 'react';
import { Input, InputProps } from './Input';

/**
 * Campo de data para prazos distantes (fim de contrato, vencimento de seguro,
 * validade de CNH). Mantem o <input type="date"> nativo -- calendario no desktop
 * e seletor do sistema no celular -- e acrescenta tres ajudas (PH-116):
 *
 *  1. atalhos relativos (+6m, +1a, +2a), unico caminho rapido no celular,
 *     onde o campo nativo nao aceita digitacao;
 *  2. dica de que da para digitar a data no desktop;
 *  3. a distancia por extenso ao lado do valor escolhido, que e o que pega
 *     ano errado digitado sem querer.
 *
 * Aritmetica de data feita em UTC a partir da string YYYY-MM-DD, nunca com
 * new Date(valorLocal): o fuso de Sao Paulo joga a data um dia para tras.
 */

export const TODAY_SENTINEL = '__today__';

/** Parte YYYY-MM-DD em [ano, mes(1-12), dia], ou null se nao for data valida. */
const parseIsoDate = (value: string): [number, number, number] | null => {
 const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
 if (!match) return null;
 const year = Number(match[1]);
 const month = Number(match[2]);
 const day = Number(match[3]);
 if (month < 1 || month > 12 || day < 1 || day > 31) return null;
 // Rejeita 31/02 e companhia: o Date normaliza para marco e mentiria o valor.
 const probe = new Date(Date.UTC(year, month - 1, day));
 if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
 return [year, month, day];
};

/** Hoje no fuso de Sao Paulo, como YYYY-MM-DD. */
export const todayIsoInSaoPaulo = (now: Date = new Date()): string =>
 new Intl.DateTimeFormat('en-CA', {
 timeZone: 'America/Sao_Paulo',
 year: 'numeric',
 month: '2-digit',
 day: '2-digit',
 }).format(now);

/**
 * Soma meses a uma data YYYY-MM-DD, prendendo o dia ao ultimo dia do mes de
 * destino: 31/01 + 1 mes = 28/02, e nao 03/03.
 */
export const addMonthsToIsoDate = (isoDate: string, months: number): string => {
 const parts = parseIsoDate(isoDate);
 if (!parts) return '';
 const [year, month, day] = parts;
 const targetMonthIndex = month - 1 + months;
 const lastDayOfTargetMonth = new Date(Date.UTC(year, targetMonthIndex + 1, 0)).getUTCDate();
 const target = new Date(Date.UTC(year, targetMonthIndex, Math.min(day, lastDayOfTargetMonth)));
 return target.toISOString().slice(0, 10);
};

const MS_PER_DAY = 86_400_000;

/**
 * Diferenca em anos/meses/dias cheios entre duas datas YYYY-MM-DD.
 *
 * Os meses cheios sao contados avancando com addMonthsToIsoDate e recuando um
 * mes se passar do destino; os dias restantes saem da diferenca entre a ancora
 * e o destino. Subtrair campo a campo e pedir emprestado do mes anterior parece
 * equivalente e nao e: de 31/01 a 01/03 o emprestimo de fevereiro (28 dias)
 * devolve -2 dias, e a distancia aparecia como "1 mes" em vez de "1 mes e 1
 * dia". Era este o defeito que o runner pegou em 21/12.
 */
const diffCalendar = (fromIso: string, toIso: string) => {
 if (!parseIsoDate(fromIso) || !parseIsoDate(toIso)) return null;
 const forward = toIso >= fromIso;
 const [startIso, endIso] = forward ? [fromIso, toIso] : [toIso, fromIso];
 const start = parseIsoDate(startIso) as [number, number, number];
 const end = parseIsoDate(endIso) as [number, number, number];

 let wholeMonths = (end[0] - start[0]) * 12 + (end[1] - start[1]);
 if (wholeMonths > 0 && addMonthsToIsoDate(startIso, wholeMonths) > endIso) wholeMonths -= 1;

 const anchorIso = addMonthsToIsoDate(startIso, wholeMonths);
 const anchor = parseIsoDate(anchorIso) as [number, number, number];
 const days = Math.round(
 (Date.UTC(end[0], end[1] - 1, end[2]) - Date.UTC(anchor[0], anchor[1] - 1, anchor[2])) / MS_PER_DAY,
 );

 return { years: Math.floor(wholeMonths / 12), months: wholeMonths % 12, days, forward };
};

/**
 * "em 1 ano e 4 meses", "em 20 dias", "hoje", "venceu ha 3 meses".
 * Mostra no maximo duas unidades -- precisao maior nao ajuda a conferir o ano.
 */
export const describeDateDistance = (
 isoDate: string,
 referenceIso: string = todayIsoInSaoPaulo(),
): string => {
 const diff = diffCalendar(referenceIso, isoDate);
 if (!diff) return '';
 const { years, months, days, forward } = diff;
 if (years === 0 && months === 0 && days === 0) return 'hoje';

 const plural = (value: number, singular: string, pluralWord: string) =>
 `${value} ${value === 1 ? singular : pluralWord}`;

 const chunks: string[] = [];
 if (years > 0) chunks.push(plural(years, 'ano', 'anos'));
 if (months > 0) chunks.push(plural(months, 'mês', 'meses'));
 if (chunks.length < 2 && days > 0 && years === 0) chunks.push(plural(days, 'dia', 'dias'));

 const span = chunks.slice(0, 2).join(' e ');
 return forward ? `em ${span}` : `venceu há ${span}`;
};

export interface DateInputProps extends Omit<InputProps, 'type' | 'value' | 'onChange'> {
 value: string;
 /** Recebe a data em YYYY-MM-DD, igual ao onChange de um input nativo. */
 onValueChange: (isoDate: string) => void;
 /**
  * Data de onde os atalhos contam. Use o inicio do contrato/apolice para que
  * "+1 ano" signifique "um ano de contrato", e nao "um ano a contar de hoje".
  * Vazia ou invalida, os atalhos contam de hoje.
  */
 baseDate?: string;
 /** Atalhos oferecidos, em meses. Lista vazia esconde a linha de atalhos. */
 shortcutsInMonths?: number[];
 /** Troca a dica de digitacao por outro texto, ou a remove com string vazia. */
 typingHint?: string;
}

/** "+6 meses", "+1 ano", "+10 anos": meses viram anos quando sao multiplos de 12. */
export const shortcutLabel = (months: number): string => {
 if (months % 12 === 0) {
 const years = months / 12;
 return `+${years} ${years === 1 ? 'ano' : 'anos'}`;
 }
 return `+${months} ${months === 1 ? 'mês' : 'meses'}`;
};

export const DateInput: React.FC<DateInputProps> = ({
 value,
 onValueChange,
 baseDate,
 shortcutsInMonths = [6, 12, 24],
 typingHint = 'dd/mm/aaaa — dá para digitar a data direto no campo',
 helperText,
 error,
 disabled,
 ...inputProps
}) => {
 const distance = value ? describeDateDistance(value) : '';
 const effectiveBase = baseDate && parseIsoDate(baseDate) ? baseDate : todayIsoInSaoPaulo();
 const baseIsToday = effectiveBase === todayIsoInSaoPaulo();

 const applyShortcut = (months: number) => {
 const next = addMonthsToIsoDate(effectiveBase, months);
 if (next) onValueChange(next);
 };

 return (
 <div className="w-full space-y-1.5">
 <Input
 {...inputProps}
 type="date"
 value={value}
 error={error}
 disabled={disabled}
 onChange={(event) => onValueChange(event.target.value)}
 />
 {shortcutsInMonths.length > 0 && (
 <div className="flex flex-wrap items-center gap-1.5">
 {shortcutsInMonths.map((months) => (
 <button
 key={months}
 type="button"
 disabled={disabled}
 onClick={() => applyShortcut(months)}
 title={baseIsToday ? `${shortcutLabel(months)} a partir de hoje` : `${shortcutLabel(months)} a partir de ${effectiveBase.split('-').reverse().join('/')}`}
 className="rounded-full border border-graphite-300 px-2.5 py-1 text-[11px] font-medium text-graphite-700 transition-colors hover:border-graphite-400 hover:bg-graphite-50 focus:outline-none focus-visible:outline-focus-ring disabled:opacity-50 dark:border-graphite-700 dark:text-graphite-200 dark:hover:bg-graphite-900"
 >
 {shortcutLabel(months)}
 </button>
 ))}
 {distance && (
 <span className="ml-0.5 text-[11px] text-graphite-500 dark:text-graphite-300">{distance}</span>
 )}
 </div>
 )}
 {shortcutsInMonths.length === 0 && distance && (
 <p className="text-[11px] text-graphite-500 dark:text-graphite-300">{distance}</p>
 )}
 {!error && helperText && (
 <p className="text-xs text-graphite-500 dark:text-graphite-300">{helperText}</p>
 )}
 {!error && !helperText && typingHint && (
 <p className="text-[11px] text-graphite-500 dark:text-graphite-300">{typingHint}</p>
 )}
 </div>
 );
};

DateInput.displayName = 'DateInput';
