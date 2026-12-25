import type { Express, Request, Response } from 'express';
import type { AuthenticatedPrincipal } from './auth';
import { MaintenanceArchiveAuthority } from './maintenanceArchiveAuthority';
import { registerMaintenancePartStockRoutes } from './maintenancePartStockRoutes';
import { MaintenanceConflictError, MaintenanceNotFoundError, MaintenanceValidationError } from './maintenanceAuthority';
import { requirePermission } from './permissionEnforcement';

const WRITE = ['ADMIN', 'MANAGER', 'OPERATIONAL_MANAGER', 'OPERATIONAL'] as const;

function actor(req: Request, res: Response): AuthenticatedPrincipal | null {
  return requirePermission(req, res, 'maintenance.write', WRITE);
}

function send(res: Response, error: unknown): void {
  if (error instanceof MaintenanceValidationError) { res.status(400).json({ error: 'Invalid maintenance request' }); return; }
  if (error instanceof MaintenanceNotFoundError) { res.status(404).json({ error: 'Not found' }); return; }
  if (error instanceof MaintenanceConflictError) { res.status(409).json({ error: 'Maintenance command conflict' }); return; }
  console.error('AUTOERP_MAINTENANCE_ARCHIVE_FAILURE', error);
  res.status(500).json({ error: 'Maintenance operation failed' });
}

export function registerMaintenanceArchiveRoutes(app: Express): void {
  registerMaintenancePartStockRoutes(app);
  app.post('/api/maintenance/work-orders/:id/archive', async (req, res) => {
    const principal = actor(req, res);
    if (!principal) return;
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {};
      const unexpected = Object.keys(body).filter((key) => key !== 'reason');
      if (unexpected.length) throw new MaintenanceValidationError('Invalid archive payload');
      res.json({ item: await MaintenanceArchiveAuthority.archiveWorkOrder(principal, req.params.id, body.reason) });
    } catch (error) {
      send(res, error);
    }
  });
}
