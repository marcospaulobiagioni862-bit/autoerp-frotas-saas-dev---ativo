import { cachedRead, invalidateCache } from './requestCache';

export type VehicleTaxType = 'IPVA_COTA_UNICA' | 'IPVA_PARCELADO' | 'LICENCIAMENTO';
export type VehicleTaxCalendarSource = 'OFFICIAL_PRESET' | 'MANUAL';

export interface VehicleTaxCalendarEntry {
  id: string;
  uf: string;
  referenceYear: number;
  plateLastDigit: number;
  taxType: VehicleTaxType;
  installment: number;
  dueDate: string;
  source?: VehicleTaxCalendarSource;
  notes: string | null;
}

export interface VehicleTaxSchedule {
  plateLastDigit: number | null;
  entries: VehicleTaxCalendarEntry[];
  generatedPayablesCount?: number;
  generatedPayablesTotal?: number;
}

export const VEHICLE_TAX_TYPE_LABELS: Record<VehicleTaxType, string> = {
  IPVA_COTA_UNICA: 'IPVA — cota única',
  IPVA_PARCELADO: 'IPVA — parcelado',
  LICENCIAMENTO: 'Licenciamento',
};

async function request(path: string, init?: RequestInit): Promise<any> {
  const response = await fetch(path, { ...init, credentials: 'include' });
  if (!response.ok) throw new Error(`Vehicle tax calendar request failed (${response.status})`);
  return await response.json();
}

export class VehicleTaxCalendarClient {
  static async list(filters: { uf?: string; referenceYear?: number } = {}): Promise<VehicleTaxCalendarEntry[]> {
    return cachedRead(`vehicle-tax-calendar:${JSON.stringify(filters)}`, async () => {
      const query = new URLSearchParams();
      if (filters.uf) query.set('uf', filters.uf);
      if (filters.referenceYear) query.set('referenceYear', String(filters.referenceYear));
      const body = await request(`/api/vehicle-tax-calendar${query.size ? `?${query}` : ''}`);
      return (body.items || []) as VehicleTaxCalendarEntry[];
    });
  }

  static async forVehicle(plate: string, uf: string, referenceYear: number, vehicleId?: string): Promise<VehicleTaxSchedule> {
    const query = new URLSearchParams({ plate, uf, referenceYear: String(referenceYear) });
    if (vehicleId) query.set('vehicleId', vehicleId);
    const body = await request(`/api/vehicle-tax-calendar/vehicle?${query}`);
    return {
      plateLastDigit: body.plateLastDigit ?? null,
      entries: (body.entries || []) as VehicleTaxCalendarEntry[],
      generatedPayablesCount: Number(body.generatedPayablesCount ?? 0),
      generatedPayablesTotal: Number(body.generatedPayablesTotal ?? 0),
    };
  }

  static async getSettings(): Promise<{ autoGenerateOfficialTaxPayables: boolean }> {
    const body = await request('/api/vehicle-tax-calendar/settings');
    return { autoGenerateOfficialTaxPayables: Boolean(body.autoGenerateOfficialTaxPayables ?? true) };
  }

  static async updateSettings(autoGenerateOfficialTaxPayables: boolean): Promise<{ autoGenerateOfficialTaxPayables: boolean }> {
    const body = await request('/api/vehicle-tax-calendar/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ autoGenerateOfficialTaxPayables }),
    });
    return { autoGenerateOfficialTaxPayables: Boolean(body.autoGenerateOfficialTaxPayables) };
  }

  static async upsert(input: Omit<VehicleTaxCalendarEntry, 'id' | 'source'>): Promise<VehicleTaxCalendarEntry> {
    invalidateCache('vehicle-tax-calendar');
    const body = await request('/api/vehicle-tax-calendar', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    return body.item as VehicleTaxCalendarEntry;
  }

  static async applyOfficialSpPreset(
    referenceYear: number,
    uf = 'SP',
  ): Promise<{
    appliedCount: number;
    referenceYear: number;
    source?: string;
    autoGenerateEnabled?: boolean;
    generatedPayablesCount?: number;
    generatedVehiclesCount?: number;
    skippedExistingCount?: number;
  }> {
    invalidateCache('vehicle-tax-calendar');
    const body = await request('/api/vehicle-tax-calendar/preset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ referenceYear, uf }),
    });
    return body;
  }

  static async generatePayables(
    vehicleId: string,
    input: { referenceYear: number; taxType: VehicleTaxType; totalAmount: number },
  ): Promise<{ items: any[] }> {
    const body = await request(`/api/vehicle-tax-calendar/vehicle/${encodeURIComponent(vehicleId)}/generate-payables`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    return body;
  }
}
