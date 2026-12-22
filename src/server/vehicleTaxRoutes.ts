import { randomUUID } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, asc, eq, lte, ne, sql } from 'drizzle-orm';
import { UnitOfWork } from '../db/uow';
import { accountPayables, vehicleTaxCalendars, vehicles } from '../db/schema';
import type { AuthenticatedPrincipal } from './auth';

function principalFrom(req: Request): AuthenticatedPrincipal | undefined {
  return (req as Request & { principal?: AuthenticatedPrincipal }).principal;
}

export function registerVehicleTaxRoutes(app: Express): void {
  // List calendar entries for the tenant
  app.get('/api/vehicle-tax-calendars', async (req: Request, res: Response) => {
    const principal = principalFrom(req);
    if (!principal?.companyId) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    try {
      const uf = typeof req.query.uf === 'string' ? req.query.uf.trim().toUpperCase() : undefined;
      const taxType = typeof req.query.taxType === 'string' ? req.query.taxType.trim().toUpperCase() : undefined;
      const exerciseYear = req.query.exerciseYear ? Number(req.query.exerciseYear) : undefined;

      const rows = await UnitOfWork.run(principal.companyId, async (tx) => {
        const rawTx = tx.getRawTransaction();
        const conditions = [eq(vehicleTaxCalendars.companyId, principal.companyId)];
        if (uf) conditions.push(eq(vehicleTaxCalendars.uf, uf));
        if (taxType) conditions.push(eq(vehicleTaxCalendars.taxType, taxType));
        if (exerciseYear && Number.isFinite(exerciseYear)) {
          conditions.push(eq(vehicleTaxCalendars.exerciseYear, exerciseYear));
        }
        return rawTx
          .select()
          .from(vehicleTaxCalendars)
          .where(and(...conditions))
          .orderBy(asc(vehicleTaxCalendars.uf), asc(vehicleTaxCalendars.plateFinal), asc(vehicleTaxCalendars.installmentNumber));
      });

      res.json(rows);
    } catch (error) {
      console.error('AUTOERP_VEHICLE_TAX_CALENDAR_LIST_ERROR', error);
      res.status(500).json({ error: 'Falha ao listar calendário de IPVA/Licenciamento.' });
    }
  });

  // Upsert calendar entry
  app.post('/api/vehicle-tax-calendars', async (req: Request, res: Response) => {
    const principal = principalFrom(req);
    if (!principal?.companyId) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const uf = String(req.body?.uf || '').trim().toUpperCase();
    const plateFinal = String(req.body?.plateFinal || '').trim();
    const exerciseYear = Number(req.body?.exerciseYear);
    const taxType = String(req.body?.taxType || '').trim().toUpperCase();
    const installmentNumber = Number(req.body?.installmentNumber || 1);
    const dueDate = String(req.body?.dueDate || '').trim();

    if (!/^[A-Z]{2}$/.test(uf) || !/^[0-9]$/.test(plateFinal) || !Number.isInteger(exerciseYear) || !['IPVA', 'LICENCIAMENTO'].includes(taxType) || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      res.status(400).json({ error: 'Parâmetros inválidos para calendário de IPVA/Licenciamento.' });
      return;
    }

    try {
      const now = new Date().toISOString();
      const saved = await UnitOfWork.run(principal.companyId, async (tx) => {
        const rawTx = tx.getRawTransaction();
        const [existing] = await rawTx
          .select()
          .from(vehicleTaxCalendars)
          .where(and(
            eq(vehicleTaxCalendars.companyId, principal.companyId),
            eq(vehicleTaxCalendars.uf, uf),
            eq(vehicleTaxCalendars.plateFinal, plateFinal),
            eq(vehicleTaxCalendars.exerciseYear, exerciseYear),
            eq(vehicleTaxCalendars.taxType, taxType),
            eq(vehicleTaxCalendars.installmentNumber, installmentNumber),
          ));

        if (existing) {
          const [updated] = await rawTx
            .update(vehicleTaxCalendars)
            .set({ dueDate, updatedAt: now })
            .where(eq(vehicleTaxCalendars.id, existing.id))
            .returning();
          return updated;
        }

        const [inserted] = await rawTx
          .insert(vehicleTaxCalendars)
          .values({
            id: randomUUID(),
            companyId: principal.companyId,
            uf,
            plateFinal,
            exerciseYear,
            taxType,
            installmentNumber,
            dueDate,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        return inserted;
      });

      res.status(201).json(saved);
    } catch (error) {
      console.error('AUTOERP_VEHICLE_TAX_CALENDAR_UPSERT_ERROR', error);
      res.status(500).json({ error: 'Falha ao salvar calendário de IPVA/Licenciamento.' });
    }
  });

  // PH-074 + PH-078: Generate account_payables obligations for a vehicle (idempotent)
  app.post('/api/vehicles/:id/tax-obligations', async (req: Request, res: Response) => {
    const principal = principalFrom(req);
    if (!principal?.companyId) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const vehicleId = String(req.params.id || '').trim();
    const exerciseYear = Number(req.body?.exerciseYear);
    const taxType = String(req.body?.taxType || '').trim().toUpperCase();
    const paymentMode = String(req.body?.paymentMode || 'COTA_UNICA').trim().toUpperCase();
    const totalAmount = Number(req.body?.totalAmount);

    if (!vehicleId || !Number.isInteger(exerciseYear) || !['IPVA', 'LICENCIAMENTO'].includes(taxType) || !Number.isFinite(totalAmount) || totalAmount <= 0) {
      res.status(400).json({ error: 'Dados inválidos para geração de obrigação.' });
      return;
    }

    try {
      const result = await UnitOfWork.run(principal.companyId, async (tx) => {
        const rawTx = tx.getRawTransaction();
        const [vehicle] = await rawTx
          .select()
          .from(vehicles)
          .where(and(eq(vehicles.companyId, principal.companyId), eq(vehicles.id, vehicleId)));

        if (!vehicle) {
          return { notFound: true as const };
        }

        const plateDigits = String(vehicle.plate || '').replace(/\D/g, '');
        const plateFinal = plateDigits.slice(-1) || '0';
        const uf = String(vehicle.registrationUf || 'SP').trim().toUpperCase();

        const calendarRows = await rawTx
          .select()
          .from(vehicleTaxCalendars)
          .where(and(
            eq(vehicleTaxCalendars.companyId, principal.companyId),
            eq(vehicleTaxCalendars.uf, uf),
            eq(vehicleTaxCalendars.plateFinal, plateFinal),
            eq(vehicleTaxCalendars.exerciseYear, exerciseYear),
            eq(vehicleTaxCalendars.taxType, taxType),
          ))
          .orderBy(asc(vehicleTaxCalendars.installmentNumber));

        if (calendarRows.length === 0) {
          return { missingCalendar: true as const, uf, plateFinal };
        }

        const selectedRows = paymentMode === 'COTA_UNICA' ? [calendarRows[0]] : calendarRows;
        const count = selectedRows.length;
        const baseAmount = Math.floor((totalAmount / count) * 100) / 100;
        const remainder = Math.round((totalAmount - baseAmount * count) * 100) / 100;
        const now = new Date().toISOString();

        const created: any[] = [];
        for (let i = 0; i < selectedRows.length; i++) {
          const cal = selectedRows[i];
          const amount = i === 0 ? baseAmount + remainder : baseAmount;
          const refCode = `TAX-${taxType}-${vehicle.id}-${exerciseYear}-${cal.installmentNumber}`;

          const [existing] = await rawTx
            .select()
            .from(accountPayables)
            .where(and(
              eq(accountPayables.companyId, principal.companyId),
              eq(accountPayables.vehicleId, vehicle.id),
              eq(accountPayables.description, `${taxType} ${exerciseYear} - ${vehicle.plate} (Parcela ${cal.installmentNumber}/${count}) [${refCode}]`),
            ));

          if (existing) {
            created.push(existing);
            continue;
          }

          const [inserted] = await rawTx
            .insert(accountPayables)
            .values({
              id: randomUUID(),
              companyId: principal.companyId,
              vehicleId: vehicle.id,
              category: taxType,
              description: `${taxType} ${exerciseYear} - ${vehicle.plate} (Parcela ${cal.installmentNumber}/${count}) [${refCode}]`,
              amount: amount.toFixed(2),
              dueDate: cal.dueDate,
              status: 'OPEN',
              createdAt: now,
              updatedAt: now,
            } as any)
            .returning();
          created.push(inserted);
        }

        return { created };
      });

      if ('notFound' in result) {
        res.status(404).json({ error: 'Veículo não encontrado.' });
        return;
      }
      if ('missingCalendar' in result) {
        res.status(400).json({ error: `Calendário não cadastrado para UF=${result.uf}, final=${result.plateFinal}.` });
        return;
      }

      res.status(201).json({ obligations: result.created });
    } catch (error) {
      console.error('AUTOERP_VEHICLE_TAX_OBLIGATION_ERROR', error);
      res.status(500).json({ error: 'Falha ao gerar obrigações de IPVA/Licenciamento.' });
    }
  });

  // PH-078: Upcoming / overdue IPVA & Licenciamento alerts (within 30 days)
  app.get('/api/vehicle-tax-alerts', async (req: Request, res: Response) => {
    const principal = principalFrom(req);
    if (!principal?.companyId) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    try {
      const limitDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const alerts = await UnitOfWork.run(principal.companyId, async (tx) => {
        const rawTx = tx.getRawTransaction();
        return rawTx
          .select()
          .from(accountPayables)
          .where(and(
            eq(accountPayables.companyId, principal.companyId),
            ne(accountPayables.status, 'PAID'),
            sql`(${accountPayables.description} LIKE 'IPVA %' OR ${accountPayables.description} LIKE 'LICENCIAMENTO %')`,
            lte(accountPayables.dueDate, limitDate),
          ))
          .orderBy(asc(accountPayables.dueDate));
      });

      res.json({ alerts });
    } catch (error) {
      console.error('AUTOERP_VEHICLE_TAX_ALERTS_ERROR', error);
      res.status(500).json({ error: 'Falha ao buscar alertas de IPVA/Licenciamento.' });
    }
  });
}
