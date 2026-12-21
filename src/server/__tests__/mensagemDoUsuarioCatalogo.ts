/**
 * PH-138 — guarda do catalogo de mensagens exibiveis.
 *
 * Exercita o codigo de producao: importa `ehMensagemDoUsuario` e
 * `marcarRespostasExibiveis` de src/server/mensagemDoUsuario.ts e o trio do
 * cliente de src/api/apiErrorPresentation.ts. Nao reimplementa nenhuma regra
 * aqui dentro, que e o padrao que CLAUDE.md 3.5 proibe.
 *
 * O caso C1 e o que impede a falha silenciosa: reescrever a redacao de uma
 * mensagem em src/server sem mexer no catalogo desligaria a exibicao dela sem
 * ninguem perceber. Aqui isso fica vermelho.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  MENSAGENS_DO_USUARIO,
  PADROES_DO_USUARIO,
  ehMensagemDoUsuario,
  marcarRespostasExibiveis,
} from '../mensagemDoUsuario';
import { ErroDeNegocio, markBusinessError, messageForUser } from '../../api/apiErrorPresentation';

let falhas = 0;
function caso(id: string, nome: string, corpo: () => void): void {
  // O helper registra o texto tecnico em console.error de proposito; aqui ele e
  // esperado e seria so ruido na saida, menos no caso A5, que mede justamente
  // esse registro e troca o console por conta propria.
  const consoleOriginal = console.error;
  if (id !== 'A5') console.error = () => undefined;
  try {
    corpo();
    console.log(`[PASS] ${id} ${nome}`);
  } catch (erro) {
    falhas += 1;
    consoleOriginal(`[FAIL] ${id} ${nome}: ${erro instanceof Error ? erro.message : String(erro)}`);
  } finally {
    console.error = consoleOriginal;
  }
}

/** Todo o fonte do servidor concatenado, para procurar as strings do catalogo. */
function fonteDoServidor(): string {
  // ESM: sem __dirname. O runner roda da raiz do repositorio (package.json).
  const raiz = join(process.cwd(), 'src', 'server');
  const partes: string[] = [readFileSync(join(process.cwd(), 'server.ts'), 'utf8')];
  const pilha = [raiz];
  while (pilha.length > 0) {
    const dir = pilha.pop() as string;
    for (const entrada of readdirSync(dir, { withFileTypes: true })) {
      // mensagemDoUsuario.ts fica FORA: ele e o proprio catalogo, e inclui-lo
      // tornava o caso C1 auto-referencial — a string sempre existia, logo o C1
      // nunca podia falhar (CLAUDE.md 3.5). Descoberto em 2026-11-27 pela
      // MUTACAO-F: a copy foi trocada na rota e o C1 seguiu verde.
      if (
        entrada.name === '__tests__' ||
        entrada.name === 'node_modules' ||
        entrada.name === 'mensagemDoUsuario.ts'
      ) continue;
      const caminho = join(dir, entrada.name);
      if (entrada.isDirectory()) pilha.push(caminho);
      else if (entrada.name.endsWith('.ts')) partes.push(readFileSync(caminho, 'utf8'));
    }
  }
  return partes.join('\n');
}

/** Resposta falsa com o minimo que o middleware usa. */
function respostaFalsa(status: number) {
  const enviado: { corpo?: unknown } = {};
  const res = { statusCode: status, json: (corpo: unknown) => { enviado.corpo = corpo; return corpo; } };
  marcarRespostasExibiveis()(null, res, () => undefined);
  return { res, enviado };
}

// ---------------------------------------------------------------- catalogo

caso('C1', 'toda mensagem exata do catalogo ainda existe em src/server', () => {
  const fonte = fonteDoServidor();
  const ausentes = MENSAGENS_DO_USUARIO.filter((m) => !fonte.includes(m));
  assert.deepEqual(
    ausentes,
    [],
    `mensagem do catalogo que nao existe mais em src/server, logo deixou de ser exibida em silencio: ${ausentes.join(' | ')}`,
  );
});

caso('C2', 'o catalogo nao tem duplicata', () => {
  const vistas = new Set<string>();
  const repetidas = MENSAGENS_DO_USUARIO.filter((m) => (vistas.has(m) ? true : (vistas.add(m), false)));
  assert.deepEqual(repetidas, [], `repetidas: ${repetidas.join(' | ')}`);
});

caso('C3', 'todo padrao do catalogo ancora inicio e fim', () => {
  for (const padrao of PADROES_DO_USUARIO) {
    const fonte = padrao.source;
    assert.ok(fonte.startsWith('^') && fonte.endsWith('$'), `padrao sem ancora: ${fonte}`);
  }
});

// ------------------------------------------------- classificacao do servidor

caso('S1', 'mensagem declarada e reconhecida', () => {
  assert.equal(ehMensagemDoUsuario('Auto de infração já cadastrado'), true);
  assert.equal(ehMensagemDoUsuario('Senha atual incorreta'), true);
  assert.equal(ehMensagemDoUsuario('E-mail ou senha incorretos.'), true);
});

caso('S2', 'rotulo interno e texto tecnico NAO sao reconhecidos', () => {
  for (const interna of [
    'Invalid approved CNH draft payload',
    'Invalid driver document intake payload',
    'Vehicle conflict',
    'Driver conflict',
    'Document AI conflict',
    'Not found',
    'Forbidden',
    'Unauthorized',
    'Falha ao carregar perfil',
    'Solicitação de multa inválida',
  ]) {
    assert.equal(ehMensagemDoUsuario(interna), false, `nao deveria ser exibivel: ${interna}`);
  }
});

caso('S3', 'mensagem montada em tempo de execucao casa pelo padrao', () => {
  assert.equal(
    ehMensagemDoUsuario("Operação negada: não é permitido alterar o campo 'email' pelo perfil pessoal."),
    true,
  );
  assert.equal(ehMensagemDoUsuario('Preencha os dados obrigatórios antes de gerar o contrato: CPF; RG.'), true);
  // o padrao nao pode virar porta para texto generico
  assert.equal(ehMensagemDoUsuario('Operação negada'), false);
});

caso('S4', 'valor que nao e string, vazio ou so espaco nunca e exibivel', () => {
  for (const v of [undefined, null, 42, {}, [], '', '   ']) {
    assert.equal(ehMensagemDoUsuario(v), false, `nao deveria ser exibivel: ${JSON.stringify(v)}`);
  }
});

// ----------------------------------------------------- middleware do servidor

caso('M1', 'resposta de erro com mensagem declarada recebe exibivel:true', () => {
  const { res, enviado } = respostaFalsa(409);
  res.json({ error: 'Auto de infração já cadastrado' });
  assert.deepEqual(enviado.corpo, { error: 'Auto de infração já cadastrado', exibivel: true });
});

caso('M2', 'resposta de erro com rotulo interno NAO recebe a marca', () => {
  const { res, enviado } = respostaFalsa(400);
  res.json({ error: 'Invalid driver document intake payload' });
  assert.deepEqual(enviado.corpo, { error: 'Invalid driver document intake payload' });
});

caso('M3', 'corpo de sucesso nunca e tocado, nem com texto igual ao do catalogo', () => {
  const { res, enviado } = respostaFalsa(200);
  res.json({ error: 'Auto de infração já cadastrado', item: { id: 'x' } });
  assert.deepEqual(enviado.corpo, { error: 'Auto de infração já cadastrado', item: { id: 'x' } });
});

caso('M4', 'array e null passam sem alteracao', () => {
  const a = respostaFalsa(400);
  a.res.json([{ error: 'Auto de infração já cadastrado' }]);
  assert.deepEqual(a.enviado.corpo, [{ error: 'Auto de infração já cadastrado' }]);
  const b = respostaFalsa(400);
  b.res.json(null);
  assert.equal(b.enviado.corpo, null);
});

// -------------------------------------------------- apresentacao no cliente

caso('A1', 'texto declarado pelo servidor chega a tela', () => {
  const erro = markBusinessError(new Error('Auto de infração já cadastrado'), true);
  assert.equal(messageForUser(erro, 'Não foi possível salvar a multa.'), 'Auto de infração já cadastrado');
});

caso('A2', 'texto tecnico do servidor NAO chega a tela; o fallback do componente chega', () => {
  const erro = markBusinessError(new Error('Invalid approved CNH draft payload'), false);
  assert.equal(
    messageForUser(erro, 'Não foi possível carregar a CNH aprovada.'),
    'Não foi possível carregar a CNH aprovada.',
  );
});

caso('A3', 'validacao escrita por nos no navegador sempre chega a tela', () => {
  const erro = new ErroDeNegocio('A KM da vistoria não pode ser menor que a KM atual do veículo.');
  assert.equal(
    messageForUser(erro, 'Não foi possível salvar a vistoria.'),
    'A KM da vistoria não pode ser menor que a KM atual do veículo.',
  );
});

caso('A4', 'erro sem marca nenhuma usa o fallback', () => {
  assert.equal(messageForUser(new TypeError('x.y is not a function'), 'Falha ao carregar.'), 'Falha ao carregar.');
  assert.equal(messageForUser('string solta', 'Falha ao carregar.'), 'Falha ao carregar.');
  assert.equal(messageForUser(undefined, 'Falha ao carregar.'), 'Falha ao carregar.');
});

caso('A5', 'o texto tecnico nao e descartado: vai para console.error', () => {
  const original = console.error;
  const vistos: unknown[] = [];
  console.error = (...args: unknown[]) => { vistos.push(args); };
  try {
    messageForUser(markBusinessError(new Error('Invalid cash-flow report payload'), false), 'Falha no relatório.');
  } finally {
    console.error = original;
  }
  assert.equal(vistos.length, 1, 'o diagnostico tecnico tem de ser registrado');
});

console.log(
  falhas === 0
    ? `Catalogo de mensagens do usuario: PASS (${MENSAGENS_DO_USUARIO.length} mensagens exatas, ${PADROES_DO_USUARIO.length} padroes)`
    : `Catalogo de mensagens do usuario: FAIL (${falhas})`,
);
process.exit(falhas === 0 ? 0 : 1);
