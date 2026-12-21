import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');
const tsxBin = path.join(repoRoot, 'node_modules', '.bin', 'tsx');

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runDbImport(envOverrides: Record<string, string>): RunResult {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NODE_ENV: '',
    DATABASE_URL: '',
    USE_PGLITE: '',
    ALLOW_EPHEMERAL_PGLITE: '',
    ...envOverrides,
  };

  const script = `
    import { db } from './src/db/index.ts';
    const sessionName = db?.session?.constructor?.name ?? 'unknown';
    console.log('DB_INIT_OK:' + sessionName);
    process.exit(0);
  `;

  const res = spawnSync(tsxBin, ['-e', script], {
    cwd: repoRoot,
    env,
    encoding: 'utf8',
    timeout: 15000,
  });

  return {
    status: res.status,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  };
}

// 1. staging sem DATABASE_URL e sem flag -> fail-fast (exit 1)
{
  const res = runDbImport({ NODE_ENV: 'staging', DATABASE_URL: '' });
  assert.equal(
    res.status,
    1,
    `[ASSERT_STAGING_FAIL_FAST] esperado exit 1 sem DATABASE_URL em staging, obtido ${res.status} (stdout=${res.stdout}, stderr=${res.stderr})`
  );
  assert.match(
    res.stderr,
    /FATAL: DATABASE_URL/,
    `[ASSERT_STAGING_FAIL_FAST_MSG] stderr deveria conter FATAL: DATABASE_URL, obtido: ${res.stderr}`
  );
  console.log('PASS 1/6: staging sem DATABASE_URL falha com exit 1 (fail-fast)');
}

// 2. development com DATABASE_URL apenas espacos e sem flag -> fail-fast (exit 1)
{
  const res = runDbImport({ NODE_ENV: 'development', DATABASE_URL: '   ' });
  assert.equal(
    res.status,
    1,
    `[ASSERT_DEV_WHITESPACE_FAIL_FAST] esperado exit 1 com DATABASE_URL em branco, obtido ${res.status}`
  );
  assert.match(
    res.stderr,
    /FATAL: DATABASE_URL/,
    `[ASSERT_DEV_WHITESPACE_MSG] stderr deveria conter FATAL: DATABASE_URL, obtido: ${res.stderr}`
  );
  console.log('PASS 2/6: development com DATABASE_URL em branco falha com exit 1');
}

// 3. production com ALLOW_EPHEMERAL_PGLITE=true -> bloqueado (exit 1)
{
  const res = runDbImport({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://user:pass@localhost:5432/prod',
    ALLOW_EPHEMERAL_PGLITE: 'true',
  });
  assert.equal(
    res.status,
    1,
    `[ASSERT_PROD_BLOCKS_PGLITE] esperado exit 1 em production com ALLOW_EPHEMERAL_PGLITE=true, obtido ${res.status}`
  );
  assert.match(
    res.stderr,
    /FATAL: Production environment requires valid DATABASE_URL/,
    `[ASSERT_PROD_BLOCKS_PGLITE_MSG] stderr inesperado: ${res.stderr}`
  );
  console.log('PASS 3/6: production bloqueia ALLOW_EPHEMERAL_PGLITE=true com exit 1');
}

// 4. staging com ALLOW_EPHEMERAL_PGLITE=true -> opt-in explicito funciona (PGlite)
{
  const res = runDbImport({
    NODE_ENV: 'staging',
    DATABASE_URL: '',
    ALLOW_EPHEMERAL_PGLITE: 'true',
  });
  assert.equal(
    res.status,
    0,
    `[ASSERT_OPT_IN_ALLOW_EPHEMERAL] esperado exit 0 com ALLOW_EPHEMERAL_PGLITE=true, obtido ${res.status} (stderr=${res.stderr})`
  );
  assert.match(
    res.stdout,
    /DB_INIT_OK:PgliteSession/,
    `[ASSERT_OPT_IN_ALLOW_EPHEMERAL_CLIENT] esperado PgliteSession, obtido: ${res.stdout}`
  );
  console.log('PASS 4/6: ALLOW_EPHEMERAL_PGLITE=true habilita PGlite explicitamente');
}

// 5. development com USE_PGLITE=true -> compatibilidade com suites existentes (PGlite)
{
  const res = runDbImport({
    NODE_ENV: 'development',
    DATABASE_URL: '',
    USE_PGLITE: 'true',
  });
  assert.equal(
    res.status,
    0,
    `[ASSERT_OPT_IN_USE_PGLITE] esperado exit 0 com USE_PGLITE=true, obtido ${res.status} (stderr=${res.stderr})`
  );
  assert.match(
    res.stdout,
    /DB_INIT_OK:PgliteSession/,
    `[ASSERT_OPT_IN_USE_PGLITE_CLIENT] esperado PgliteSession, obtido: ${res.stdout}`
  );
  console.log('PASS 5/6: USE_PGLITE=true preserva compatibilidade com suites PGlite');
}

// 6. staging com DATABASE_URL valida -> usa node-postgres Pool (nao PGlite)
{
  const res = runDbImport({
    NODE_ENV: 'staging',
    DATABASE_URL: 'postgres://user:pass@localhost:5432/autoerp_staging',
  });
  assert.equal(
    res.status,
    0,
    `[ASSERT_POSTGRES_POOL] esperado exit 0 com DATABASE_URL valida, obtido ${res.status} (stderr=${res.stderr})`
  );
  assert.match(
    res.stdout,
    /DB_INIT_OK:NodePgSession/,
    `[ASSERT_POSTGRES_POOL_CLIENT] esperado NodePgSession, obtido: ${res.stdout}`
  );
  console.log('PASS 6/6: staging com DATABASE_URL valida inicializa node-postgres Pool');
}

console.log('PH-085 dbStartupFailFastRegression: ALL 6 ASSERTIONS PASS');
