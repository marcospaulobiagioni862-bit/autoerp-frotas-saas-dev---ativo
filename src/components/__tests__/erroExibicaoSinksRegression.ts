/**
 * PH-138 — invariante de vigilancia: o padrao antigo de exibicao de erro nao volta.
 *
 * O QUE ESTE RUNNER E, E O QUE ELE NAO E
 * Ele NAO prova que messageForUser funciona — isso e o
 * mensagemDoUsuarioCatalogo.ts, que chama o codigo de producao, e as mutacoes
 * A e B registradas no card. Este aqui tem uma funcao so: impedir que o padrao
 *
 *     setError(cause instanceof Error ? cause.message : 'Falha ao X.')
 *
 * volte a aparecer em src/components. Isso e uso legitimo de invariante
 * textual (regra 3.2-d: vigiar que algo nao volte), nunca prova de
 * comportamento.
 *
 * POR QUE ELE EXISTE
 * O PH-138 migrou 223 pontos em 2026-11-18 sobre a base b499f969. Ao mergear
 * em staging-app em 2026-11-27, 7 ocorrencias do padrao tinham reaparecido em
 * 6 componentes — duas delas em arquivos que a migracao ja havia limpado
 * (ContractExecutionPanel.tsx, DriverDetailsModal.tsx). Sem vigilancia, cada
 * semana de desenvolvimento reintroduz ocorrencias e o card volta.
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const RAIZ = join(process.cwd(), 'src', 'components');

/** Exibicao do texto cru do erro: o que o PH-138 tirou da tela. */
const PADROES_PROIBIDOS: ReadonlyArray<{ regex: RegExp; porque: string }> = [
  {
    regex: /(setError|setErro|setMensagem|setMessage)\s*\([^)]*\b\w+\s+instanceof\s+Error\s*\?\s*\w+\.message/,
    porque: 'texto cru do erro indo para o estado de exibicao; use messageForUser(erro, fallback)',
  },
  {
    regex: /\btext:\s*\w+\s+instanceof\s+Error\s*\?\s*\w+\.message/,
    porque: 'texto cru do erro indo para um campo de mensagem de interface; use messageForUser(erro, fallback)',
  },
  {
    regex: /\$\{\s*\w+\.message\s*\}/,
    porque: 'mensagem crua interpolada em texto de tela (o vazamento achado em DriverCnhIntakeModal.tsx:252)',
  },
];

function arquivosTsx(diretorio: string): string[] {
  const achados: string[] = [];
  for (const entrada of readdirSync(diretorio)) {
    const caminho = join(diretorio, entrada);
    if (statSync(caminho).isDirectory()) {
      achados.push(...arquivosTsx(caminho));
      continue;
    }
    if (entrada.endsWith('.tsx')) achados.push(caminho);
  }
  return achados;
}

const arquivos = arquivosTsx(RAIZ);

// Se a varredura olhar a arvore errada, a invariante passa a vazio e nao
// protege nada (regra 3.2-e). Este piso falha alto nesse caso.
// O piso e 120 porque a contagem medida em 2026-11-27, na arvore mesclada, foi
// de 132 arquivos .tsx em src/components (find src/components -name '*.tsx').
assert.ok(
  arquivos.length >= 120,
  `varredura encontrou apenas ${arquivos.length} arquivos .tsx em ${RAIZ}; a invariante estaria passando a vazio`,
);

const ocorrencias: string[] = [];
for (const arquivo of arquivos) {
  const linhas = readFileSync(arquivo, 'utf8').split('\n');
  linhas.forEach((linha, indice) => {
    for (const { regex, porque } of PADROES_PROIBIDOS) {
      if (regex.test(linha)) {
        const relativo = arquivo.slice(process.cwd().length + 1);
        ocorrencias.push(`${relativo}:${indice + 1} — ${porque}\n    ${linha.trim().slice(0, 160)}`);
      }
    }
  });
}

assert.equal(
  ocorrencias.length,
  0,
  `padrao antigo de exibicao de erro encontrado em ${ocorrencias.length} ponto(s):\n\n${ocorrencias.join('\n')}\n`,
);

console.log(
  `Sinks de exibicao de erro na interface: PASS (${arquivos.length} arquivos .tsx varridos, ${PADROES_PROIBIDOS.length} padroes proibidos, 0 ocorrencia)`,
);
