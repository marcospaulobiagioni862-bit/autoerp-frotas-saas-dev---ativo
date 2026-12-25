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

export async function loadUserPermissionGrants(
  executor: any,
  companyId: string,
  userId: string,
  fallbackPermissions?: readonly string[] | null,
): Promise<string[]> {
  const fallback = Array.isArray(fallbackPermissions)
    ? Array.from(new Set(fallbackPermissions.map((p) => String(p).trim()).filter(Boolean)))
    : [];

  if (!(await hasTable(executor, 'user_permission_grants'))) {
    return fallback;
  }

  const rows = await executor
    .select({ permission: userPermissionGrants.permission })
    .from(userPermissionGrants)
    .where(
      and(
        eq(userPermissionGrants.companyId, companyId),
        eq(userPermissionGrants.userId, userId)
      )
    );

  if (rows.length > 0) {
    return Array.from(
      new Set(
        rows
          .map((r: { permission: string }) => String(r.permission || '').trim())
          .filter(Boolean)
      )
    );
  }

  return fallback;
}

export async function syncUserPermissionGrants(
  executor: any,
  companyId: string,
  userId: string,
  permissions: readonly string[],
  grantedBy?: string | null,
): Promise<void> {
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
