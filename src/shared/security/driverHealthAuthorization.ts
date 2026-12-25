export type DriverHealthAction = 'VIEW_DRIVER_HEALTH' | 'EDIT_DRIVER_HEALTH';

export interface DriverHealthUserContext {
  userId: string;
  role: string;
  active: boolean;
  companyId: string;
  isAdmin?: boolean;
  permissions?: string[];
}

const CANONICAL_ROLES = [
  'ADMIN',
  'MANAGER',
  'OPERATIONAL_MANAGER',
  'FINANCIAL',
  'OPERATIONAL',
  'READONLY',
] as const;

export function hasDriverHealthPermission(
  action: DriverHealthAction,
  userContext?: DriverHealthUserContext
): boolean {
  if (!userContext?.userId || userContext.active === false) return false;
  if (userContext.isAdmin === true) return true;
  const roleUpper = String(userContext.role).toUpperCase();
  if (!CANONICAL_ROLES.includes(roleUpper as (typeof CANONICAL_ROLES)[number])) return false;
  const permissions = userContext.permissions || [];
  if (permissions.includes('*') || permissions.includes(action)) return true;
  if (action === 'VIEW_DRIVER_HEALTH' && (permissions.includes('drivers.health.read') || permissions.includes('drivers.health.write'))) return true;
  if (action === 'EDIT_DRIVER_HEALTH' && permissions.includes('drivers.health.write')) return true;
  return roleUpper === 'ADMIN' || roleUpper === 'MANAGER' || roleUpper === 'OPERATIONAL_MANAGER';
}

export function isDriverHealthAuthorized(
  action: DriverHealthAction,
  driverCompanyId: string,
  userContext?: DriverHealthUserContext
): boolean {
  return Boolean(
    hasDriverHealthPermission(action, userContext) &&
    userContext &&
    driverCompanyId === userContext.companyId
  );
}
