import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROLE_COMPATIBILITY_GRANTS } from '../src/server/permissionsCatalog';

function formatSqlStringArray(values: readonly string[]): string {
  const unique = Array.from(new Set(values));
  if (unique.length === 0) return 'ARRAY[]::text[]';
  const lines = unique.map((item) => `        '${item.replace(/'/g, "''")}'`);
  return `ARRAY[\n${lines.join(',\n')}\n      ]`;
}

export function renderHardenedSeedSql(): string {
  const roleCases = Object.entries(ROLE_COMPATIBILITY_GRANTS)
    .map(([role, perms]) => `      WHEN '${role}' THEN ${formatSqlStringArray(perms)}`)
    .join('\n');

  return `-- Hardening do seed de user_permission_grants (AUTOERP-31):
-- Gerado a partir de src/server/permissionsCatalog.ts (ROLE_COMPATIBILITY_GRANTS).
-- Nao editar manualmente; para regenerar execute: npm run generate:permission-seed
-- 1. Remove integralmente os grants semeados pelo 0098 para impedir sobrescrita de
--    permissoes explicitas (inclusive array vazio '{}') e grants do ramo ELSE permissivo.
-- 2. Preserva grants explicitos quando permissions IS NOT NULL e nao-vazio.
-- 3. Semeia por papel (apenas quando permissions IS NULL) usando ROLE_COMPATIBILITY_GRANTS.

DELETE FROM user_permission_grants
WHERE granted_by = 'migration_0098_seed';

INSERT INTO user_permission_grants (id, company_id, user_id, permission, granted_by)
SELECT
  md5(src.company_id || ':' || src.user_id || ':' || p.perm),
  src.company_id,
  src.user_id,
  p.perm,
  'migration_0101_seed'
FROM (
  SELECT
    m.company_id,
    m.user_id,
    m.permissions
  FROM user_company_memberships m
  WHERE m.active = true
  UNION ALL
  SELECT
    u.company_id,
    u.id AS user_id,
    u.permissions
  FROM users u
  WHERE NOT EXISTS (
    SELECT 1
    FROM user_company_memberships m
    WHERE m.user_id = u.id
      AND m.company_id = u.company_id
  )
) src
CROSS JOIN LATERAL unnest(src.permissions) AS p(perm)
WHERE src.permissions IS NOT NULL
  AND cardinality(src.permissions) > 0
  AND btrim(p.perm) <> ''
ON CONFLICT (company_id, user_id, permission) DO NOTHING;

INSERT INTO user_permission_grants (id, company_id, user_id, permission, granted_by)
SELECT
  md5(src.company_id || ':' || src.user_id || ':' || p.perm),
  src.company_id,
  src.user_id,
  p.perm,
  'migration_0101_seed'
FROM (
  SELECT
    m.company_id,
    m.user_id,
    m.role
  FROM user_company_memberships m
  WHERE m.active = true
    AND m.permissions IS NULL
  UNION ALL
  SELECT
    u.company_id,
    u.id AS user_id,
    u.role
  FROM users u
  WHERE u.permissions IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM user_company_memberships m
      WHERE m.user_id = u.id
        AND m.company_id = u.company_id
    )
) src
CROSS JOIN LATERAL (
  SELECT unnest(
    CASE upper(src.role)
${roleCases}
      ELSE ARRAY[]::text[]
    END
  ) AS perm
) p
ON CONFLICT (company_id, user_id, permission) DO NOTHING;
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const sqlOutput = renderHardenedSeedSql();
  const outPath = join(process.cwd(), 'drizzle/0101_harden_user_permission_grants_seed.sql');
  if (process.argv.includes('--write')) {
    writeFileSync(outPath, sqlOutput, 'utf8');
    console.log(`Generated ${outPath}`);
  } else {
    process.stdout.write(sqlOutput);
  }
}
