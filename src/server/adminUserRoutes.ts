import type { Express, Request, Response } from 'express';
import type { AuthenticatedPrincipal } from './auth';
import {
  AdminUserAuthority,
  AdminUserConflictError,
  AdminUserForbiddenError,
  AdminUserNotFoundError,
  type AdminUserActor,
} from './adminUserAuthority';
import { requirePermission } from './permissionEnforcement';
import { PERMISSIONS_CATALOG, VALID_PERMISSION_KEYS } from './permissionsCatalog';

class AdminUserValidationError extends Error {}

function requirePrincipal(req: Request, res: Response, permission = 'admin.users.write'): AuthenticatedPrincipal | null {
  return requirePermission(req, res, permission);
}

function actorFrom(item: AuthenticatedPrincipal, req?: Request): AdminUserActor {
  const forwarded = req?.headers?.['x-forwarded-for'];
  const rawIp = typeof forwarded === 'string'
    ? forwarded.split(',')[0].trim()
    : req?.ip || req?.socket?.remoteAddress || undefined;

  return {
    companyId: item.companyId,
    userId: item.userId,
    name: item.name,
    role: item.role,
    isAdmin: item.isAdmin === true,
    permissions: Array.isArray(item.permissions) ? item.permissions : [],
    ipAddress: rawIp ? String(rawIp) : undefined,
  };
}

function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AdminUserValidationError();
  return value as Record<string, unknown>;
}

function parseActiveBody(value: unknown): boolean {
  const body = objectBody(value);
  if (Object.keys(body).length !== 1 || !Object.prototype.hasOwnProperty.call(body, 'active')) {
    throw new AdminUserValidationError();
  }
  if (typeof body.active !== 'boolean') throw new AdminUserValidationError();
  return body.active;
}

function parsePermissionsBody(value: unknown): { role: string; permissions: string[] } {
  const body = objectBody(value);
  if (typeof body.role !== 'string' || body.role.trim() === '') throw new AdminUserValidationError();
  if (!Array.isArray(body.permissions) || !body.permissions.every((item) => typeof item === 'string')) {
    throw new AdminUserValidationError();
  }
  return { role: body.role.trim(), permissions: body.permissions as string[] };
}

function sendError(res: Response, error: unknown): void {
  if (error instanceof AdminUserValidationError) {
    res.status(400).json({ error: 'Invalid user administration request' });
    return;
  }
  if (error instanceof AdminUserForbiddenError) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  if (error instanceof AdminUserNotFoundError) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  if (error instanceof AdminUserConflictError) {
    res.status(409).json({ error: 'User administration conflict' });
    return;
  }
  console.error('AUTOERP_ADMIN_USER_API_FAILURE', error);
  res.status(500).json({ error: 'User administration operation failed' });
}

export function registerAdminUserRoutes(app: Express): void {
  app.get('/api/admin/users', async (req, res) => {
    const p = requirePrincipal(req, res, 'admin.users.read');
    if (!p) return;
    try {
      res.json({ items: await AdminUserAuthority.list(actorFrom(p)) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get('/api/admin/access-logs', async (req, res) => {
    const p = requirePrincipal(req, res, 'admin.users.read');
    if (!p) return;
    try {
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.floor(rawLimit))) : 50;
      res.json({ items: await AdminUserAuthority.listAccessLogs(actorFrom(p), limit) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.patch('/api/admin/users/:id/status', async (req, res) => {
    const p = requirePrincipal(req, res);
    if (!p) return;
    try {
      const active = parseActiveBody(req.body);
      res.json({ item: await AdminUserAuthority.setActive(actorFrom(p), req.params.id, active) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.get('/api/admin/permissions/catalog', async (req, res) => {
    const p = requirePrincipal(req, res, 'admin.users.read');
    if (!p) return;
    res.json({ items: PERMISSIONS_CATALOG });
  });

  app.get('/api/admin/users/:id/grants', async (req, res) => {
    const p = requirePrincipal(req, res, 'admin.users.read');
    if (!p) return;
    try {
      const items = await AdminUserAuthority.list(actorFrom(p));
      const target = items.find((u) => u.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.json({
        userId: target.id,
        role: target.role,
        isAdmin: Boolean(target.isAdmin),
        permissions: target.permissions ?? [],
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.put('/api/admin/users/:id/grants', async (req, res) => {
    const p = requirePrincipal(req, res, 'admin.users.write');
    if (!p) return;
    try {
      const body = objectBody(req.body);
      if (!Array.isArray(body.permissions) || !body.permissions.every((item) => typeof item === 'string')) {
        throw new AdminUserValidationError();
      }
      const grants = (body.permissions as string[]).map((g) => g.trim()).filter(Boolean);
      if (grants.some((g) => g !== '*' && !VALID_PERMISSION_KEYS.has(g))) {
        throw new AdminUserValidationError();
      }
      const items = await AdminUserAuthority.list(actorFrom(p));
      const target = items.find((u) => u.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const updated = await AdminUserAuthority.setPermissions(actorFrom(p), req.params.id, target.role, grants);
      res.json({ item: updated });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.patch('/api/admin/users/:id/permissions', async (req, res) => {
    const p = requirePrincipal(req, res);
    if (!p) return;
    try {
      const { role, permissions } = parsePermissionsBody(req.body);
      res.json({ item: await AdminUserAuthority.setPermissions(actorFrom(p), req.params.id, role, permissions) });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.post('/api/admin/users', async (req, res) => {
    const p = requirePrincipal(req, res);
    if (!p) return;
    try {
      const { name, email, role, permissions, companyId, password } = req.body || {};
      if (!name || !email || !role) {
        res.status(400).json({ error: 'Nome, e-mail e perfil de acesso são obrigatórios.' });
        return;
      }
      res.status(201).json({
        item: await AdminUserAuthority.provisionUser(actorFrom(p, req), {
          name,
          email,
          role,
          permissions,
          companyId: typeof companyId === 'string' ? companyId : undefined,
          password: typeof password === 'string' ? password : undefined,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  app.patch('/api/admin/users/:id', async (req, res) => {
    const p = requirePrincipal(req, res);
    if (!p) return;
    try {
      const { name, email, phone, role, password } = req.body || {};
      res.json({
        item: await AdminUserAuthority.updateUser(actorFrom(p, req), req.params.id, {
          name: typeof name === 'string' ? name : undefined,
          email: typeof email === 'string' ? email : undefined,
          phone: typeof phone === 'string' ? phone : undefined,
          role: typeof role === 'string' ? role : undefined,
          password: typeof password === 'string' ? password : undefined,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });
}
