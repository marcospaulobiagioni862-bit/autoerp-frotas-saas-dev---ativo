-- PH-078: Origem da linha do calendário (OFFICIAL_PRESET vs MANUAL) e chave por empresa
-- para geração automática de contas a pagar a partir do calendário oficial.
ALTER TABLE vehicle_tax_calendar
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'MANUAL';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'vehicle_tax_calendar_source_chk'
  ) THEN
    ALTER TABLE vehicle_tax_calendar
      ADD CONSTRAINT vehicle_tax_calendar_source_chk
      CHECK (source IN ('OFFICIAL_PRESET', 'MANUAL'));
  END IF;
END $$;

ALTER TABLE tenant_operational_configs
  ADD COLUMN IF NOT EXISTS auto_generate_official_tax_payables boolean NOT NULL DEFAULT true;
