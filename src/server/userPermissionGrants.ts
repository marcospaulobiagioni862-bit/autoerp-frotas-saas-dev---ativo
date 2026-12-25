import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { userPermissionGrants } from '../db/schema';

export async function hasTable(executor: any, tableName: string): Promise<boolean> {
  try {
    const res: any = await executor.execute(sql`SELECT to_regclass(${tableName}) AS reg`);
    return Boolean(res?.rows?.[0]?.reg || res?.[0]?.reg);
  } catch {
    return false;
  }
}

export async function hasColumn(executor: any, tableName: string, columnName: string): Promise<boolean> {
  try {
    const res: any = await executor.execute(
      sql`SELECT 1 FROM information_schema.columns WHERE table_name = ${tableName} AND column_name = ${columnName} LIMIT 1`
    );
    return Boolean(res?.rows?.length || res?.length);
  } catch {
    return false;
  }
}

export async function readUserIsAdminFlag(executor: any, userId: string): Promise<boolean> {
  if (!(await hasColumn(executor, 'users', 'is_admin'))) {
    return false;
  }
  const res: any = await executor.execute(
    sql`SELECT is_admin FROM users WHERE id = ${userId} LIMIT 1`
  );
  const row = res?.rows?.[0] || res?.[0];
  return row?.is_admin === true;
}

const SEED_GRANTED_BY_REGEX = /^migration_\d{4}_seed$/;

export async function loadUserPermissionGrants(
  executor: any,
  companyId: string,
  userId: string,
  fallbackPermissions?: readonly string[] | null,
): Promise<string[]> {
  const hasExplicitFallback = Array.isArray(fallbackPermissions);
  const explicitFallback = hasExplicitFallback
    ? Array.from(new Set(fallbackPermissions.map((p) => String(p).trim()).filter(Boolean)))
    : [];

  if (!(await hasTable(executor, 'user_permission_grants'))) {
    return explicitFallback;
  }

  const rows: Array<{ permission: string; grantedBy: string | null }> = await executor
    .select({
      permission: userPermissionGrants.permission,
      grantedBy: userPermissionGrants.grantedBy,
    })
    .from(userPermissionGrants)
    .where(
      and(
        eq(userPermissionGrants.companyId, companyId),
        eq(userPermissionGrants.userId, userId)
      )
    );

  const cleanPerms = (items: Array<{ permission: string }>) =>
    Array.from(
      new Set(
        items
          .map((r) => String(r.permission || '').trim())
          .filter(Boolean)
      )
    );

  // Grants explicitamente atribuídos por administradores prevalecem sobre qualquer seed.
  const adminGrantedRows = rows.filter(
    (r) => !SEED_GRANTED_BY_REGEX.test(String(r.grantedBy || ''))
  );
  if (adminGrantedRows.length > 0) {
    return cleanPerms(adminGrantedRows);
  }

  // Usuário com array explícito na coluna legada (inclusive [] -> fail-closed):
  // linhas de seed de migration (ex.: migration_0098_seed) nunca podem sobrescrevê-lo.
  if (hasExplicitFallback) {
    return explicitFallback;
  }

  // Usuário legado com permissions IS NULL: aceitar apenas seed endurecido (nunca 0098).
  const hardenedRows = rows.filter(
    (r) => String(r.grantedBy || '') !== 'migration_0098_seed'
  );
  if (hardenedRows.length > 0) {
    return cleanPerms(hardenedRows);
  }

  return [];
}

export async function syncUserPermissionGrants(
  executor: any,
  companyId: string,
  userId: string,
  permissions: readonly string[],
  grantedBy?: string | null,
): Promise<void> {
  if (typeof executor?.delete !== 'function' || typeof executor?.insert !== 'function') {
    return;
  }
  if (!(await hasTable(executor, 'user_permission_grants'))) {
    return;
  }

  const clean = Array.from(new Set(permissions.map((p) => p.trim()).filter(Boolean)));

  await executor
    .delete(userPermissionGrants)
    .where(
      and(
        eq(userPermissionGrants.companyId, companyId),
        eq(userPermissionGrants.userId, userId)
      )
    );

  if (clean.length === 0) {
    return;
  }

  const values = clean.map((permission) => ({
    id: createHash('md5').update(`${companyId}:${userId}:${permission}`).digest('hex'),
    companyId,
    userId,
    permission,
    grantedBy: grantedBy || null,
  }));

  await executor
    .insert(userPermissionGrants)
    .values(values)
    .onConflictDoNothing();
}
