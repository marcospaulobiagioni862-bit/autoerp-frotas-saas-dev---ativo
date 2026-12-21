/**
 * PH-116 — prova da aritmetica dos atalhos de data e do texto de distancia.
 *
 * Este runner CHAMA as funcoes de producao exportadas por DateInput.tsx. Nao ha
 * reimplementacao da regra aqui dentro e nao ha assercao sobre o TEXTO do
 * arquivo: as duas coisas que o CLAUDE.md 3.5/3.6 proibe como prova de
 * comportamento. Mutar addMonthsToIsoDate ou describeDateDistance em producao
 * tem de deixar este runner vermelho.
 */
import { strict as assert } from 'node:assert';
import {
 addMonthsToIsoDate,
 describeDateDistance,
 shortcutLabel,
 todayIsoInSaoPaulo,
} from '../DateInput';

let checks = 0;
const check = (name: string, run: () => void) => {
 run();
 checks += 1;
 console.log(`[PASS] ${name}`);
};

// --- addMonthsToIsoDate -----------------------------------------------------

check('+1 ano sobre data comum', () => {
 assert.equal(addMonthsToIsoDate('2026-05-02', 12), '2027-05-02');
});

check('+6 meses virando o ano', () => {
 assert.equal(addMonthsToIsoDate('2026-10-15', 6), '2027-04-15');
});

check('+2 anos', () => {
 assert.equal(addMonthsToIsoDate('2026-12-21', 24), '2028-12-21');
});

check('dia 31 preso ao ultimo dia do mes de destino (31/01 +1m = 28/02)', () => {
 assert.equal(addMonthsToIsoDate('2026-01-31', 1), '2026-02-28');
});

check('29/02 de ano bissexto +1 ano cai em 28/02', () => {
 assert.equal(addMonthsToIsoDate('2028-02-29', 12), '2029-02-28');
});

check('fevereiro de ano bissexto como destino mantem o dia 29', () => {
 assert.equal(addMonthsToIsoDate('2028-01-31', 1), '2028-02-29');
});

check('data invalida nao inventa resultado', () => {
 assert.equal(addMonthsToIsoDate('', 12), '');
 assert.equal(addMonthsToIsoDate('2026-02-31', 12), '');
 assert.equal(addMonthsToIsoDate('02/05/2027', 12), '');
});

// --- describeDateDistance ---------------------------------------------------

check('distancia de 1 ano e 4 meses, o exemplo do relato do Marcos', () => {
 // Referencia fixa: o teste nao pode depender do dia em que roda.
 assert.equal(describeDateDistance('2027-05-02', '2026-01-02'), 'em 1 ano e 4 meses');
});

check('distancia curta em dias', () => {
 assert.equal(describeDateDistance('2026-12-31', '2026-12-21'), 'em 10 dias');
});

check('singular sem "s"', () => {
 assert.equal(describeDateDistance('2027-12-21', '2026-12-21'), 'em 1 ano');
 assert.equal(describeDateDistance('2026-12-22', '2026-12-21'), 'em 1 dia');
 assert.equal(describeDateDistance('2027-01-21', '2026-12-21'), 'em 1 mês');
});

check('mesma data diz hoje', () => {
 assert.equal(describeDateDistance('2026-12-21', '2026-12-21'), 'hoje');
});

check('data no passado aparece como vencida, nao como futura', () => {
 assert.equal(describeDateDistance('2026-09-21', '2026-12-21'), 'venceu há 3 meses');
});

check('CNH vencida ha mais de ano mostra o ano', () => {
 assert.equal(describeDateDistance('2024-11-21', '2026-12-21'), 'venceu há 2 anos e 1 mês');
});

check('no maximo duas unidades', () => {
 const span = describeDateDistance('2028-03-15', '2026-01-02');
 assert.equal(span, 'em 2 anos e 2 meses');
 assert.equal((span.match(/ e /g) || []).length, 1, 'nunca tres unidades encadeadas');
});

check('dia emprestado do mes anterior ao de destino', () => {
 // 31/01 -> 01/03 nao pode virar "1 mes e 1 dia" nem estourar.
 assert.equal(describeDateDistance('2026-03-01', '2026-01-31'), 'em 1 mês e 1 dia');
});

check('valor invalido nao vira texto', () => {
 assert.equal(describeDateDistance('', '2026-12-21'), '');
 assert.equal(describeDateDistance('2026-13-01', '2026-12-21'), '');
});

// --- shortcutLabel ----------------------------------------------------------

check('rotulo em anos quando multiplo de 12', () => {
 assert.equal(shortcutLabel(12), '+1 ano');
 assert.equal(shortcutLabel(24), '+2 anos');
 assert.equal(shortcutLabel(60), '+5 anos');
 assert.equal(shortcutLabel(120), '+10 anos');
});

check('rotulo em meses quando nao fecha ano', () => {
 assert.equal(shortcutLabel(6), '+6 meses');
 assert.equal(shortcutLabel(1), '+1 mês');
});

// --- todayIsoInSaoPaulo -----------------------------------------------------

check('hoje sai no formato do input nativo', () => {
 assert.match(todayIsoInSaoPaulo(), /^\d{4}-\d{2}-\d{2}$/);
});

check('fuso de Sao Paulo, nao UTC: 21h de SP ainda e o mesmo dia', () => {
 // 2026-12-22T01:30:00Z = 22/12 em UTC, mas 21/12 22:30 em Sao Paulo.
 assert.equal(todayIsoInSaoPaulo(new Date('2026-12-22T01:30:00Z')), '2026-12-21');
});

console.log(`\n${checks}/${checks} verificacoes passaram (PH-116, atalhos de data).`);
