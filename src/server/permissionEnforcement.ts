import type { Request, Response } from 'express';
import type { AuthenticatedPrincipal } from './auth';
import { expandPermissionToken, LEGACY_PERMISSION_ALIASES } from './permissionsCatalog';

export interface PermissionSubject {
  userId?: string | null;
  companyId?: string | null;
  role?: string | null;
  isAdmin?: boolean | null;
  permissions?: readonly string[] | null;
}

export class PermissionDeniedError extends Error {
  constructor(permission: string) {
    super(`Forbidden: missing permission ${permission}`);
    this.name = 'PermissionDeniedError';
  }
}

export function isAdminSubject(subject: PermissionSubject | null | undefined): boolean {
  if (!subject) return false;
  if (subject.isAdmin === true) return true;
  const role = String(subject.role || '').trim().toUpperCase();
  if (role === 'ADMIN') return true;
  const permissions = Array.isArray(subject.permissions) ? subject.permissions : [];
  return permissions.includes('*');
}

export function resolveEffectivePermissions(subject: PermissionSubject | null | undefined): Set<string> {
  if (!subject) return new Set<string>();
  const resolved = new Set<string>();

  if (Array.isArray(subject.permissions)) {
    for (const perm of subject.permissions) {
      if (typeof perm === 'string' && perm.trim() !== '') {
        for (const expanded of expandPermissionToken(perm)) {
          resolved.add(expanded);
        }
      }
    }
  }

  return resolved;
}

export function hasAnyPermission(
  subject: PermissionSubject | null | undefined,
  permissionsRequired: readonly string[],
  legacyAllowedRoles?: readonly string[],
): boolean {
  if (!subject) return false;
  if (isAdminSubject(subject)) return true;

  const effective = resolveEffectivePermissions(subject);
  if (effective.has('*')) {
    return true;
  }

  for (const required of permissionsRequired) {
    if (effective.has(required)) {
      return true;
    }
    const aliases = LEGACY_PERMISSION_ALIASES[required];
    if (aliases && aliases.some((alias) => effective.has(alias))) {
      return true;
    }
  }

  if (legacyAllowedRoles && legacyAllowedRoles.length > 0) {
    const role = String(subject.role || '').trim().toUpperCase();
    if (legacyAllowedRoles.some((allowed) => String(allowed).trim().toUpperCase() === role)) {
      return true;
    }
  }

  return false;
}

export function hasPermission(
  subject: PermissionSubject | null | undefined,
  permission: string,
  legacyAllowedRoles?: readonly string[],
): boolean {
  return hasAnyPermission(subject, [permission], legacyAllowedRoles);
}

export function assertPermission(
  subject: PermissionSubject | null | undefined,
  permission: string,
  legacyAllowedRoles?: readonly string[],
): void {
  if (!hasPermission(subject, permission, legacyAllowedRoles)) {
    throw new PermissionDeniedError(permission);
  }
}

export function assertAnyPermission(
  subject: PermissionSubject | null | undefined,
  permissionsRequired: readonly string[],
  legacyAllowedRoles?: readonly string[],
): void {
  if (!hasAnyPermission(subject, permissionsRequired, legacyAllowedRoles)) {
    throw new PermissionDeniedError(permissionsRequired.join(' | '));
  }
}

export function requireAnyPermission(
  req: Request,
  res: Response,
  permissionsRequired: readonly string[],
  legacyAllowedRoles?: readonly string[],
): AuthenticatedPrincipal | null {
  const principal = (req as Request & { principal?: AuthenticatedPrincipal }).principal;
  if (!principal) {
    res.status(401).json({ error: 'Unauthorized: Authentication required' });
    return null;
  }
  if (!principal.userId || !principal.companyId) {
    res.status(403).json({ error: 'Forbidden' });
    return null;
  }
  if (!hasAnyPermission(principal, permissionsRequired, legacyAllowedRoles)) {
    res.status(403).json({ error: 'Forbidden' });
    return null;
  }
  return principal;
}

export function requirePermission(
  req: Request,
  res: Response,
  permission: string,
  legacyAllowedRoles?: readonly string[],
): AuthenticatedPrincipal | null {
  return requireAnyPermission(req, res, [permission], legacyAllowedRoles);
}
