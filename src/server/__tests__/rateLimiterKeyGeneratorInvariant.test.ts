import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * PH-124 — Invariante estática para rate limiters (keyGenerator determinístico).
 *
 * Por que esta invariante é estática (sobre o código-fonte) e não apenas comportamental:
 * Em ambiente local e no CI, req.ip é 127.0.0.1 (estável), então testes comportamentais
 * veem RateLimit-Remaining decrementar mesmo sem keyGenerator. No Render (produção),
 * há múltiplos saltos de proxy e req.ip muda a cada requisição (balanceador interno),
 * congelando o contador (ver server.ts:158-166, originalmente server.ts:149-157).
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

interface RateLimitBlock {
  file: string;
  name: string;
  line: number;
  body: string;
}

/**
 * Exceções explicitamente documentadas de limiters que NÃO usam keyGenerator determinístico.
 * Qualquer novo limiter sem keyGenerator deve falhar esta invariante até ser corrigido ou
 * justificado conscientemente aqui.
 */
const ALLOWED_EXCEPTIONS: Record<string, { file: string; reason: string }> = {
  cspReportRateLimiter: {
    file: 'server.ts',
    reason:
      'Coletor de violações CSP enviado pelo navegador sem sessão (standardHeaders: false, limit: 60/min); exceção consciente.',
  },
};

/**
 * Limiters obrigatórios conhecidos que precisam continuar sendo encontrados e auditados
 * (evita que a invariante passe "a vazio" caso arquivos sejam movidos ou virem stubs).
 */
const REQUIRED_KNOWN_LIMITERS: Array<{ file: string; name: string }> = [
  { file: 'server.ts', name: 'loginAccountRateLimiter' },
  { file: 'server.ts', name: 'loginGlobalRateLimiter' },
  { file: 'src/server/bootstrapRoutes.ts', name: 'bootstrapRateLimiter' },
  { file: 'src/server/contractRoutes.ts', name: 'publicContractPdfResourceRateLimiter' },
  { file: 'src/server/contractRoutes.ts', name: 'publicContractPdfGlobalRateLimiter' },
  { file: 'src/server/driverFormTokenRoutes.ts', name: 'publicDriverFormGlobalRateLimiter' },
  { file: 'src/server/driverFormTokenRoutes.ts', name: 'publicDriverFormResourceRateLimiter' },
];

function collectServerSourceFiles(): string[] {
  const files: string[] = [path.join(REPO_ROOT, 'server.ts')];
  const serverDir = path.join(REPO_ROOT, 'src', 'server');

  function walk(dir: string): void {
    for (const entry of readdirSync(dir)) {
      if (entry === '__tests__' || entry === 'node_modules') {
        continue;
      }
      const fullPath = path.join(dir, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        walk(fullPath);
      } else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts') && !entry.endsWith('.spec.ts')) {
        files.push(fullPath);
      }
    }
  }

  walk(serverDir);
  return files.sort();
}

function stripComments(source: string): string {
  // Remove comentários de bloco /* ... */ e de linha // ... preservando quebras de linha
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '');
}

function extractRateLimitBlocks(relativeFile: string, source: string): RateLimitBlock[] {
  const blocks: RateLimitBlock[] = [];
  const callRegex = /(?:(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*)?rateLimit\s*\(\s*\{/g;
  let match: RegExpExecArray | null;

  while ((match = callRegex.exec(source)) !== null) {
    const limiterName = match[1] ?? '<anonymous>';
    const openBraceIndex = source.indexOf('{', match.index);
    if (openBraceIndex === -1) {
      continue;
    }

    const line = source.slice(0, match.index).split('\n').length;

    // Extrai o bloco balanceado { ... } respeitando strings simples, duplas e template literals
    let depth = 0;
    let i = openBraceIndex;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let escaped = false;

    for (; i < source.length; i++) {
      const ch = source[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && (inSingle || inDouble || inTemplate)) {
        escaped = true;
        continue;
      }
      if (!inDouble && !inTemplate && ch === "'") {
        inSingle = !inSingle;
        continue;
      }
      if (!inSingle && !inTemplate && ch === '"') {
        inDouble = !inDouble;
        continue;
      }
      if (!inSingle && !inDouble && ch === '`') {
        inTemplate = !inTemplate;
        continue;
      }
      if (inSingle || inDouble || inTemplate) {
        continue;
      }
      if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          break;
        }
      }
    }

    assert.equal(
      depth,
      0,
      `Bloco rateLimit({ ... }) desbalanceado em ${relativeFile}:${line} (${limiterName}).`
    );

    const body = source.slice(openBraceIndex, i + 1);
    blocks.push({
      file: relativeFile,
      name: limiterName,
      line,
      body,
    });
  }

  return blocks;
}

function hasDeterministicKeyGenerator(blockBody: string): boolean {
  const codeWithoutComments = stripComments(blockBody);
  // Aceita propriedade `keyGenerator: ...` ou método abreviado `keyGenerator(...)`
  return /\bkeyGenerator\s*(?::|\()/.test(codeWithoutComments);
}

function run(): void {
  const sourceFiles = collectServerSourceFiles();
  const allBlocks: RateLimitBlock[] = [];

  for (const absPath of sourceFiles) {
    const relPath = path.relative(REPO_ROOT, absPath).split(path.sep).join('/');
    const content = readFileSync(absPath, 'utf8');
    if (!content.includes('rateLimit(') && !content.includes('rateLimit (')) {
      continue;
    }
    const blocks = extractRateLimitBlocks(relPath, content);
    allBlocks.push(...blocks);
  }

  // 1. Garante que os limiters obrigatórios conhecidos foram encontrados (evita passar a vazio)
  for (const required of REQUIRED_KNOWN_LIMITERS) {
    const found = allBlocks.find((b) => b.file === required.file && b.name === required.name);
    assert.ok(
      found,
      `[INVARIANT_REQUIRED_LIMITER_MISSING] Limiter obrigatório "${required.name}" não encontrado em ${required.file}. ` +
        `Se foi movido ou renomeado, atualize REQUIRED_KNOWN_LIMITERS em rateLimiterKeyGeneratorInvariant.test.ts.`
    );
  }

  // 2. Valida que todo bloco rateLimit({ ... }) possui keyGenerator determinístico (salvo exceção documentada)
  const violations: string[] = [];
  const audited: string[] = [];

  for (const block of allBlocks) {
    const exception = ALLOWED_EXCEPTIONS[block.name];
    if (exception && exception.file === block.file) {
      // Confirma que a exceção documentada ainda preserva standardHeaders: false
      const cleanBody = stripComments(block.body);
      assert.match(
        cleanBody,
        /\bstandardHeaders\s*:\s*false\b/,
        `[INVARIANT_EXCEPTION_DRIFT] Exceção "${block.name}" (${block.file}:${block.line}) mudou e não tem mais standardHeaders: false.`
      );
      audited.push(`EXCEÇÃO DOCUMENTADA: ${block.file}:${block.line} (${block.name}) — ${exception.reason}`);
      continue;
    }

    if (!hasDeterministicKeyGenerator(block.body)) {
      violations.push(
        `[INVARIANT_KEY_GENERATOR_MISSING] ${block.file}:${block.line} (${block.name}) não define keyGenerator determinístico. ` +
          `No Render há múltiplos saltos de proxy e req.ip muda a cada requisição, congelando o contador do rate limiter ` +
          `(ver server.ts:158-166, ref. histórica server.ts:149-157).`
      );
    } else {
      audited.push(`OK: ${block.file}:${block.line} (${block.name}) possui keyGenerator`);
    }
  }

  assert.equal(
    violations.length,
    0,
    `Falha na invariante estática de rate limiter (PH-124):\n${violations.join('\n')}`
  );

  console.log(`✓ Invariante estática de rate limiter (PH-124) validada em ${allBlocks.length} bloco(s):`);
  for (const line of audited) {
    console.log(`  - ${line}`);
  }
}

run();
