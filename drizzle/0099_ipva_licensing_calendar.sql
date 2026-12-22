-- PH-074 / PH-078: IPVA and Licensing calendar by UF, plate final digit, and exercise year
CREATE TABLE IF NOT EXISTS vehicle_tax_calendars (
  id text PRIMARY KEY,
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  uf text NOT NULL,
  plate_final text NOT NULL,
  exercise_year integer NOT NULL,
  tax_type text NOT NULL,
  installment_number integer NOT NULL DEFAULT 1,
  due_date text NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  CONSTRAINT vehicle_tax_calendars_unique UNIQUE (company_id, uf, plate_final, exercise_year, tax_type, installment_number)
);

CREATE INDEX IF NOT EXISTS idx_vehicle_tax_calendars_lookup
  ON vehicle_tax_calendars (company_id, uf, plate_final, exercise_year, tax_type);

ALTER TABLE vehicle_tax_calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicle_tax_calendars FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_policy ON vehicle_tax_calendars;
CREATE POLICY tenant_isolation_policy ON vehicle_tax_calendars
  USING (company_id = current_setting('app.current_tenant', true))
  WITH CHECK (company_id = current_setting('app.current_tenant', true));
