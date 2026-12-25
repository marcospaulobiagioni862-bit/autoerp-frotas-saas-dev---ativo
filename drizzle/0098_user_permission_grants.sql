ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

UPDATE users SET is_admin = true WHERE upper(role) = 'ADMIN' AND is_admin = false;

CREATE TABLE IF NOT EXISTS user_permission_grants (
  id text PRIMARY KEY,
  company_id text NOT NULL,
  user_id text NOT NULL,
  permission text NOT NULL,
  granted_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS user_permission_grants_company_user_perm_idx
  ON user_permission_grants (company_id, user_id, permission);

-- Seed de compatibilidade idempotente: garante que nenhum usuário existente perca acesso no deploy.
INSERT INTO user_permission_grants (id, company_id, user_id, permission, granted_by)
SELECT
  md5(u.company_id || ':' || u.id || ':' || p.perm),
  u.company_id,
  u.id,
  p.perm,
  'migration_0098_seed'
FROM users u
CROSS JOIN LATERAL (
  SELECT unnest(
    CASE upper(u.role)
      WHEN 'ADMIN' THEN ARRAY[
        'admin.users.read','admin.users.write','company.profile.read','company.profile.write',
        'vehicles.read','vehicles.write','trackers.read','trackers.write',
        'drivers.read','drivers.write','documents.read','documents.write',
        'contracts.read','contracts.write','contract_templates.write','security_deposits.write',
        'maintenance.read','maintenance.write','traffic_tickets.read','traffic_tickets.write',
        'tolls.read','tolls.write','insurance.read','insurance.write',
        'financial.read','financial.write','financial.reversal','recurring.read','recurring.write',
        'reports.read','whatsapp.read','whatsapp.write'
      ]
      WHEN 'MANAGER' THEN ARRAY[
        'admin.users.read','admin.users.write','company.profile.read','company.profile.write',
        'vehicles.read','vehicles.write','trackers.read','trackers.write',
        'drivers.read','drivers.write','documents.read','documents.write',
        'contracts.read','contracts.write','contract_templates.write','security_deposits.write',
        'maintenance.read','maintenance.write','traffic_tickets.read','traffic_tickets.write',
        'tolls.read','tolls.write','insurance.read','insurance.write',
        'financial.read','financial.write','financial.reversal','recurring.read','recurring.write',
        'reports.read','whatsapp.read','whatsapp.write'
      ]
      WHEN 'OPERATIONAL_MANAGER' THEN ARRAY[
        'company.profile.read','vehicles.read','vehicles.write','trackers.read','trackers.write',
        'drivers.read','drivers.write','documents.read','documents.write',
        'contracts.read','contracts.write','contract_templates.write',
        'maintenance.read','maintenance.write','traffic_tickets.read','traffic_tickets.write',
        'tolls.read','tolls.write','insurance.read','insurance.write',
        'reports.read','whatsapp.read','whatsapp.write'
      ]
      WHEN 'OPERATIONAL' THEN ARRAY[
        'company.profile.read','vehicles.read','vehicles.write','trackers.read','trackers.write',
        'drivers.read','drivers.write','documents.read','documents.write',
        'contracts.read','contracts.write','maintenance.read','maintenance.write',
        'traffic_tickets.read','traffic_tickets.write','tolls.read','tolls.write',
        'insurance.read','insurance.write','reports.read','whatsapp.read','whatsapp.write'
      ]
      WHEN 'FINANCIAL_MANAGER' THEN ARRAY[
        'company.profile.read','contracts.read','documents.read',
        'financial.read','financial.write','financial.reversal',
        'recurring.read','recurring.write','security_deposits.write','reports.read'
      ]
      WHEN 'FINANCIAL' THEN ARRAY[
        'company.profile.read','contracts.read','documents.read',
        'financial.read','financial.write','recurring.read','recurring.write',
        'security_deposits.write','reports.read'
      ]
      WHEN 'FINANCE' THEN ARRAY[
        'company.profile.read','contracts.read','documents.read',
        'financial.read','financial.write','recurring.read','recurring.write',
        'security_deposits.write','reports.read'
      ]
      ELSE ARRAY[
        'company.profile.read','vehicles.read','trackers.read',
        'drivers.read','documents.read','contracts.read','maintenance.read',
        'traffic_tickets.read','tolls.read','insurance.read','financial.read',
        'recurring.read','reports.read','whatsapp.read'
      ]
    END
  ) AS perm
) p
ON CONFLICT (company_id, user_id, permission) DO NOTHING;
