-- AUTOERP-20: dedicated vehicle_type ('CARRO' | 'MOTO') for maintenance rule scope resolution
ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS vehicle_type text NOT NULL DEFAULT 'CARRO';

ALTER TABLE vehicles
  DROP CONSTRAINT IF EXISTS vehicles_vehicle_type_check;

ALTER TABLE vehicles
  ADD CONSTRAINT vehicles_vehicle_type_check CHECK (vehicle_type IN ('CARRO', 'MOTO'));

UPDATE vehicles
SET vehicle_type = 'MOTO',
    updated_at = NOW()
WHERE vehicle_type = 'CARRO'
  AND (
    LOWER(COALESCE(category, '')) LIKE '%moto%'
    OR LOWER(COALESCE(brand || ' ' || model, '')) LIKE '%honda cg%'
    OR LOWER(COALESCE(brand || ' ' || model, '')) LIKE '%triumph tiger%'
    OR LOWER(COALESCE(model, '')) ~* '\m(fazer|lander|factor|nmax|pcx|biz|cg ?160|xre ?300|cb ?500)\M'
  );

CREATE INDEX IF NOT EXISTS idx_vehicles_company_type ON vehicles(company_id, vehicle_type);
