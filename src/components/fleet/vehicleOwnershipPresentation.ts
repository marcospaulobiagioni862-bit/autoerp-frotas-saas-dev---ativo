import { VehicleOwnerType } from '../../types/enums';

/**
 * Canonical UI labels, filter options, and badge styles for vehicle ownership types.
 * Single source of truth shared across fleet cards, details, forms, and traffic tickets.
 */
export const VEHICLE_OWNER_TYPE_LABELS: Record<VehicleOwnerType, string> = {
  [VehicleOwnerType.COMPANY]: 'Próprio da Empresa (CNPJ)',
  [VehicleOwnerType.FINANCED_LEASING]: 'Financiado / Leasing (Banco)',
  [VehicleOwnerType.PARTNER]: 'Veículo de Sócio (CPF)',
  [VehicleOwnerType.THIRD_PARTY]: 'Terceiro (Sublocação)',
};

export interface VehicleOwnerTypeOption {
  value: VehicleOwnerType;
  label: string;
}

export interface VehicleOwnerFilterOption {
  value: 'ALL' | VehicleOwnerType;
  label: string;
}

export const VEHICLE_OWNER_TYPE_OPTIONS: VehicleOwnerTypeOption[] = [
  { value: VehicleOwnerType.COMPANY, label: VEHICLE_OWNER_TYPE_LABELS[VehicleOwnerType.COMPANY] },
  { value: VehicleOwnerType.FINANCED_LEASING, label: VEHICLE_OWNER_TYPE_LABELS[VehicleOwnerType.FINANCED_LEASING] },
  { value: VehicleOwnerType.PARTNER, label: VEHICLE_OWNER_TYPE_LABELS[VehicleOwnerType.PARTNER] },
  { value: VehicleOwnerType.THIRD_PARTY, label: VEHICLE_OWNER_TYPE_LABELS[VehicleOwnerType.THIRD_PARTY] },
];

export const VEHICLE_OWNER_FILTER_OPTIONS: VehicleOwnerFilterOption[] = [
  { value: 'ALL', label: 'Todas titularidades' },
  ...VEHICLE_OWNER_TYPE_OPTIONS,
];

/** Returns the operator-facing label for a persisted VehicleOwnerType value. */
export function vehicleOwnerTypeLabel(ownerType?: string | null): string {
  if (!ownerType) return 'Titularidade n/d';
  return VEHICLE_OWNER_TYPE_LABELS[ownerType as VehicleOwnerType] ?? 'Titularidade n/d';
}

/** Returns badge Tailwind classes matching the persisted VehicleOwnerType value. */
export function vehicleOwnerTypeBadgeClassName(ownerType?: string | null): string {
  switch (ownerType) {
    case VehicleOwnerType.COMPANY:
      return 'bg-graphite-100 text-graphite-700 border-graphite-200 dark:bg-graphite-800 dark:text-graphite-300 dark:border-graphite-700';
    case VehicleOwnerType.PARTNER:
      return 'bg-surface-sunken text-fg-secondary border-border dark:text-fg-secondary dark:border-border';
    case VehicleOwnerType.FINANCED_LEASING:
      return 'bg-warning-bg text-warning-text border-warning-border ';
    case VehicleOwnerType.THIRD_PARTY:
      return 'bg-info-bg text-info-text border-info-border ';
    default:
      return 'bg-graphite-100 text-graphite-500 border-graphite-200 dark:bg-graphite-800 dark:text-graphite-400 dark:border-graphite-700';
  }
}
