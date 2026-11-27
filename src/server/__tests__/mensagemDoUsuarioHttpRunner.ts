/**
 * PH-138 — medicao pelo caminho de rede (regra 3.7-g), contra o server.ts real.
 *
 * O QUE ISTO MEDE, E POR QUE NAO BASTAVA O CATALOGO
 * O mensagemDoUsuarioCatalogo.ts chama as funcoes de producao em memoria. Ele
 * nao prova que o middleware marcarRespostasExibiveis() esta montado no app
 * real, na ordem certa, antes das rotas. Este runner sobe o PROPRIO server.ts
 * (importar o modulo executa startServer()) e faz requisicoes HTTP de verdade,
 * lendo o corpo que o navegador receberia.
 *
 * BANCO DESCARTAVEL (regra 3.7-i): PGlite em memoria, com as migrations REAIS
 * de drizzle/ aplicadas uma a uma — nao ha CREATE TABLE inventado aqui, que e
 * a armadilha da regra 3.2-g. Nada toca banco de producao: PGlite nao abre
 * socket.
 *
 * O CONTRASTE QUE IMPORTA
 *   declarada no catalogo     -> corpo com exibivel:true  -> a tela mostra o texto do servidor
 *   nao declarada (tecnica)   -> corpo SEM exibivel       -> a tela mostra o fallback do componente
 *   resposta de sucesso       -> corpo SEM exibivel       -> o middleware so toca status >= 400
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

process.env.USE_PGLITE = 'true';
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';
process.env.PORT = String(21380 + Math.floor(Math.random() * 500));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const EMPRESA = 'co-ph138-http';
const USUARIO = 'us-ph138-http';
const EMAIL = 'ph138-http@exemplo.local';
const SENHA_CERTA = 'Senha-Correta-ph138';
const USUARIO_SEM_SENHA = 'us-ph138-sem-senha';

const { db } = await import('../../db/index.js');
const { sql } = await import('drizzle-orm');

// 1. Migrations reais, na ordem.
let aplicadas = 0;
for (const arquivo of readdirSync('drizzle').filter((nome) => nome.endsWith('.sql')).sort()) {
  try {
    await db.$client.exec(readFileSync(`drizzle/${arquivo}`, 'utf8'));
    aplicadas += 1;
  } catch {
    // Migrations com sintaxe que o PGlite nao aceita sao puladas, como nos
    // outros runners locais do repositorio. O piso abaixo garante que a
    // suite nao siga contra um banco praticamente vazio.
  }
}
assert.ok(aplicadas >= 50, `apenas ${aplicadas} migrations aplicadas; banco insuficiente para medir`);
await db.execute(sql`CREATE OR REPLACE FUNCTION pg_advisory_xact_lock(bigint) RETURNS void LANGUAGE SQL AS 'SELECT NULL::void'`);

// 2. Fixture minima: empresa, usuario e credencial com hash de producao.
const { hashPassword } = await import('../password.js');
const hash = await hashPassword(SENHA_CERTA);
await db.execute(sql`INSERT INTO companies (id, name, document, status) VALUES (${EMPRESA}, 'Empresa PH-138 HTTP', '00000000000000', 'ACTIVE')`);
await db.execute(sql`INSERT INTO users (id, company_id, name, email, role, active) VALUES (${USUARIO}, ${EMPRESA}, 'Usuario PH-138', ${EMAIL}, 'ADMIN', true)`);
await db.execute(sql`INSERT INTO user_credentials (user_id, password_hash) VALUES (${USUARIO}, ${hash})`);
// Segundo usuario, de proposito SEM credencial: exercita a mensagem reescrita
// em 2026-11-27 ('Este usuario ainda nao tem senha cadastrada.').
await db.execute(sql`INSERT INTO users (id, company_id, name, email, role, active) VALUES (${USUARIO_SEM_SENHA}, ${EMPRESA}, 'Usuario sem senha', ${'sem-senha-' + EMAIL}, 'ADMIN', true)`);

// 3. Sobe o servidor de producao. O import executa startServer().
await import('../../../server.js');
for (let tentativa = 0; tentativa < 60; tentativa += 1) {
  try {
    await fetch(`${BASE}/api/attachments/storage/status`, { headers: { 'x-company-id': EMPRESA } });
    break;
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

interface Medicao {
  readonly rotulo: string;
  readonly status: number;
  readonly corpo: Record<string, unknown>;
}

async function medir(rotulo: string, caminho: string, init: RequestInit = {}): Promise<Medicao> {
  const resposta = await fetch(`${BASE}${caminho}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      'x-company-id': EMPRESA,
      'x-user-id': USUARIO,
      ...(init.headers || {}),
    },
  });
  const texto = await resposta.text();
  let corpo: Record<string, unknown> = {};
  try {
    const json: unknown = JSON.parse(texto);
    if (json && typeof json === 'object' && !Array.isArray(json)) corpo = json as Record<string, unknown>;
  } catch {
    corpo = { naoJson: texto.slice(0, 120) };
  }
  console.log(`  ${rotulo}: HTTP ${resposta.status} ${JSON.stringify(corpo).slice(0, 180)}`);
  return { rotulo, status: resposta.status, corpo };
}

console.log('--- PH-138: medicao HTTP contra o server.ts real ---');
console.log(`  migrations aplicadas: ${aplicadas}`);

// H1 — mensagem DECLARADA, em rota autenticada que consulta o banco.
const h1 = await medir('H1 senha atual errada (declarada)', '/api/me/change-password', {
  method: 'POST',
  body: JSON.stringify({ currentPassword: 'senha-que-nao-e-a-dele', newPassword: 'Outra-Senha-123456' }),
});
assert.equal(h1.status, 400, 'H1 deveria responder 400');
assert.equal(h1.corpo.error, 'Senha atual incorreta', 'H1 deveria devolver a mensagem de negocio');
assert.equal(h1.corpo.exibivel, true, 'H1: mensagem do catalogo tem de chegar marcada ao cliente');

// H2 — mensagem DECLARADA, no login, sem sessao.
const h2 = await medir('H2 login com senha errada (declarada)', '/api/auth/login', {
  method: 'POST',
  body: JSON.stringify({ email: EMAIL, password: 'nao-e-a-senha' }),
});
assert.equal(h2.status, 401, 'H2 deveria responder 401');
assert.equal(h2.corpo.error, 'E-mail ou senha incorretos.', 'H2 deveria devolver a copy humanizada');
assert.equal(h2.corpo.exibivel, true, 'H2: mensagem do catalogo tem de chegar marcada');

// H3 — mensagem TECNICA de validacao de schema, em rota autenticada.
const h3 = await medir('H3 payload invalido (tecnica)', '/api/contracts', {
  method: 'POST',
  body: JSON.stringify({ nada: 'aqui' }),
});
assert.equal(h3.status, 400, 'H3 deveria responder 400');
assert.match(String(h3.corpo.error), /^Invalid /, 'H3 deveria devolver o texto tecnico do servidor');
assert.equal(h3.corpo.exibivel, undefined, 'H3: texto tecnico NAO pode chegar marcado — e o defeito que o card existe para fechar');

// H4 — resposta de SUCESSO nunca recebe a marca.
const h4 = await medir('H4 resposta de sucesso', '/api/attachments/storage/status');
assert.equal(h4.status, 200, 'H4 deveria responder 200');
assert.equal(h4.corpo.exibivel, undefined, 'H4: o middleware so pode tocar resposta de erro');

// H5 — mensagem REESCRITA em 2026-11-27 (era 'Credencial nao configurada para
// este usuario'). Troca de copy que nao atualize o catalogo desliga a exibicao
// em silencio; aqui isso aparece como falha.
const h5 = await medir('H5 copy reescrita em 27/11 (declarada)', '/api/me/change-password', {
  method: 'POST',
  headers: { 'x-user-id': USUARIO_SEM_SENHA },
  body: JSON.stringify({ currentPassword: 'qualquer-coisa', newPassword: 'Outra-Senha-123456' }),
});
assert.equal(h5.status, 400, 'H5 deveria responder 400');
assert.equal(h5.corpo.error, 'Este usuário ainda não tem senha cadastrada.', 'H5: a copy nova tem de ser a que o servidor devolve');
assert.equal(h5.corpo.exibivel, true, 'H5: copy reescrita tem de seguir marcada — senao a troca de texto amordacou a mensagem');

console.log(
  `Medicao HTTP do PH-138: PASS (5 respostas medidas no caminho de rede, ${aplicadas} migrations reais, PGlite descartavel)`,
);
process.exit(0);
