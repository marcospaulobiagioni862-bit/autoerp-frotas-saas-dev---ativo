import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ESLint } from 'eslint';

async function main(): Promise<void> {
  console.log('--- AUTOERP-43: ESLint Config & 4-Defect Detection Regression ---');

  const eslint = new ESLint({ cwd: process.cwd() });

  const tsProbeSource = [
    "import { readFileSync } from 'node:fs';",
    'const naoUsada = 42;',
    "console.log('esquecido');",
    'async function g(): Promise<void> { return undefined; }',
    'g();',
    'export const ok = 1;',
  ].join('\n');

  const [tsResult] = await eslint.lintText(tsProbeSource, {
    filePath: join(process.cwd(), 'src/server/userPermissionGrants.ts'),
  });

  const tsRuleIds = tsResult.messages.map((m) => m.ruleId);
  console.log('Detected TS rules:', tsResult.messages.map((m) => `${m.line}:${m.column} ${m.severity === 2 ? 'error' : 'warning'} ${m.ruleId}`).join(' | '));

  const unusedVarHits = tsResult.messages.filter((m) => m.ruleId === '@typescript-eslint/no-unused-vars');
  assert.ok(unusedVarHits.length >= 2, 'ESLint deve reportar import morto e variavel nao usada (@typescript-eslint/no-unused-vars)');
  assert.ok(tsRuleIds.includes('no-console'), 'ESLint deve reportar console.log esquecido (no-console)');
  assert.ok(tsRuleIds.includes('@typescript-eslint/no-floating-promises'), 'ESLint deve reportar promise sem await (@typescript-eslint/no-floating-promises)');

  const tsxProbeSource = [
    "import React, { useState } from 'react';",
    'export function BadHookComponent({ flag }: { flag: boolean }) {',
    '  if (flag) {',
    '    const [x] = useState(0);',
    '    return React.createElement("span", null, x);',
    '  }',
    '  return null;',
    '}',
  ].join('\n');

  const [tsxResult] = await eslint.lintText(tsxProbeSource, {
    filePath: join(process.cwd(), 'src/components/documents/DocumentCenter.tsx'),
  });
  const tsxRuleIds = tsxResult.messages.map((m) => m.ruleId);
  assert.ok(tsxRuleIds.includes('react-hooks/rules-of-hooks'), 'ESLint deve reportar violacao de react-hooks/rules-of-hooks em .tsx');

  console.log('PASS: ESLint detecta os 4 defeitos do card (import morto, var nao usada, console.log, promise sem await) + react-hooks');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
