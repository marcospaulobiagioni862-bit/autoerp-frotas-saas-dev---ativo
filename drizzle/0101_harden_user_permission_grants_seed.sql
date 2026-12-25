-- Hardening do seed de user_permission_grants (AUTOERP-31):
-- 1. Remove grants semeados pelo 0098 quando:
--    (a) o role é desconhecido/digitado errado (ramo ELSE antigo concedia 14 leituras inclusive financial.read), ou
--    (b) o usuário já possui array explícito permissions (vazio '{}' -> fail-closed; não-vazio -> deve preservar os grants explícitos em vez de sobrescrever pelo papel).
-- 2. Preserva grants explícitos já existentes em users.permissions / user_company_memberships.permissions quando não-nulos e não-vazios.
-- 3. Semeia por papel (apenas quando permissions IS NULL) para papéis canônicos conhecidos (incluindo READONLY e novas chaves granulares), sem ramo ELSE permissivo.

DELETE FROM user_permission_grants g
USING users u
WHERE g.user_id = u.id
  AND g.company_id = u.company_id
  AND g.granted_by = 'migration_0098_seed'
  AND (
    upper(u.role) NOT IN (
      'ADMIN', 'MANAGER', 'OPERATIONAL_MANAGER', 'OPERATIONAL',
      'FINANCIAL_MANAGER', 'FINANCIAL', 'FINANCE', 'READONLY'
    )
    OR u.permissions IS NOT NULL
  );

INSERT INTO user_permission_grants (id, company_id, user_id, permission, granted_by)
SELECT
  md5(src.company_id || ':' || src.user_id || ':' || p.perm),
  src.company_id,
  src.user_id,
  p.perm,
  'migration_0101_seed'
FROM (
  SELECT u.company_id, u.id AS user_id, u.permissions
  FROM users u
  WHERE u.permissions IS NOT NULL AND cardinality(u.permissions) > 0
  UNION
  SELECT m.company_id, m.user_id, m.permissions
  FROM user_company_memberships m
  WHERE m.active = true AND m.permissions IS NOT NULL AND cardinality(m.permissions) > 0
) src
CROSS JOIN LATERAL unnest(src.permissions) AS p(perm)
WHERE btrim(p.perm) <> ''
ON CONFLICT (company_id, user_id, permission) DO NOTHING;

INSERT INTO user_permission_grants (id, company_id, user_id, permission, granted_by)
SELECT
  md5(src.company_id || ':' || src.user_id || ':' || p.perm),
  src.company_id,
  src.user_id,
  p.perm,
  'migration_0101_seed'
FROM (
  SELECT u.company_id, u.id AS user_id, u.role
  FROM users u
  WHERE u.permissions IS NULL
  UNION
  SELECT m.company_id, m.user_id, m.role
  FROM user_company_memberships m
  WHERE m.active = true AND m.permissions IS NULL
) src
CROSS JOIN LATERAL (
  SELECT unnest(
    CASE upper(src.role)
      WHEN 'ADMIN' THEN ARRAY[
        'admin.users.read','admin.users.write','company.profile.read','company.profile.write',
        'vehicles.read','vehicles.write','vehicles.change_status','vehicles.record_km','vehicles.archive','vehicles.delete',
        'inspections.read','inspections.write',
        'trackers.read','trackers.write','telemetry.read','telemetry.ingest','telemetry.review',
        'drivers.read','drivers.write','drivers.health.read','drivers.health.write',
        'documents.read','documents.write',
        'contracts.read','contracts.write','contracts.sign','contracts.cancel','contracts.close','contracts.archive','contracts.bill',
        'contract_templates.read','contract_templates.write','security_deposits.write',
        'maintenance.read','maintenance.write','traffic_tickets.read','traffic_tickets.write',
        'tolls.read','tolls.write','insurance.read','insurance.write',
        'financial.read','financial.write','financial.receivable.write','financial.payable.write',
        'financial.receipt.register','financial.payment.register','financial.master_data.write',
        'financial.overdue.write','financial.reconciliation.read','financial.reconciliation.write',
        'financial.renegotiation.write','financial.transfer.write','financial.period.write',
        'financial.reversal','recurring.read','recurring.write',
        'operations.read','operations.write','reports.read','reports.ai.review','whatsapp.read','whatsapp.write'
      ]
      WHEN 'MANAGER' THEN ARRAY[
        'admin.users.read','admin.users.write','company.profile.read','company.profile.write',
        'vehicles.read','vehicles.write','vehicles.change_status','vehicles.record_km','vehicles.archive',
        'inspections.read','inspections.write',
        'trackers.read','trackers.write','telemetry.read','telemetry.ingest','telemetry.review',
        'drivers.read','drivers.write','drivers.health.read','drivers.health.write',
        'documents.read','documents.write',
        'contracts.read','contracts.write','contracts.sign','contracts.cancel','contracts.close','contracts.archive','contracts.bill',
        'contract_templates.read','contract_templates.write','security_deposits.write',
        'maintenance.read','maintenance.write','traffic_tickets.read','traffic_tickets.write',
        'tolls.read','tolls.write','insurance.read','insurance.write',
        'financial.read','financial.write','financial.receivable.write','financial.payable.write',
        'financial.receipt.register','financial.payment.register','financial.master_data.write',
        'financial.overdue.write','financial.reconciliation.read','financial.reconciliation.write',
        'financial.renegotiation.write','financial.transfer.write','financial.period.write',
        'financial.reversal','recurring.read','recurring.write',
        'operations.read','operations.write','reports.read','reports.ai.review','whatsapp.read','whatsapp.write'
      ]
      WHEN 'OPERATIONAL_MANAGER' THEN ARRAY[
        'company.profile.read',
        'vehicles.read','vehicles.write','vehicles.change_status','vehicles.record_km','vehicles.archive',
        'inspections.read','inspections.write',
        'trackers.read','trackers.write','telemetry.read','telemetry.ingest','telemetry.review',
        'drivers.read','drivers.write','drivers.health.read','drivers.health.write',
        'documents.read','documents.write',
        'contracts.read','contracts.write','contracts.sign','contracts.cancel','contracts.close','contracts.archive','contracts.bill',
        'contract_templates.read','contract_templates.write',
        'maintenance.read','maintenance.write','traffic_tickets.read','traffic_tickets.write',
        'tolls.read','tolls.write','insurance.read','insurance.write',
        'operations.read','operations.write','reports.read','reports.ai.review','whatsapp.read','whatsapp.write'
      ]
      WHEN 'OPERATIONAL' THEN ARRAY[
        'company.profile.read',
        'vehicles.read','vehicles.write','vehicles.change_status','vehicles.record_km',
        'inspections.read','inspections.write',
        'trackers.read','trackers.write','telemetry.read','telemetry.ingest','telemetry.review',
        'drivers.read','drivers.write',
        'documents.read','documents.write',
        'contracts.read','contracts.write',
        'contract_templates.read',
        'maintenance.read','maintenance.write','traffic_tickets.read','traffic_tickets.write',
        'tolls.read','tolls.write','insurance.read','insurance.write',
        'operations.read','operations.write','reports.read','reports.ai.review','whatsapp.read','whatsapp.write'
      ]
      WHEN 'FINANCIAL_MANAGER' THEN ARRAY[
        'company.profile.read','contracts.read','contracts.bill','documents.read','contract_templates.read',
        'financial.read','financial.write','financial.receivable.write','financial.payable.write',
        'financial.receipt.register','financial.payment.register','financial.master_data.write',
        'financial.overdue.write','financial.reconciliation.read','financial.reconciliation.write',
        'financial.renegotiation.write','financial.transfer.write','financial.period.write',
        'financial.reversal','recurring.read','recurring.write','security_deposits.write','reports.read'
      ]
      WHEN 'FINANCIAL' THEN ARRAY[
        'company.profile.read','contracts.read','contracts.bill','documents.read','contract_templates.read',
        'financial.read','financial.write','financial.receivable.write','financial.payable.write',
        'financial.receipt.register','financial.payment.register','financial.master_data.write',
        'financial.overdue.write','financial.reconciliation.read','financial.reconciliation.write',
        'financial.renegotiation.write','financial.transfer.write','financial.period.write',
        'recurring.read','recurring.write','security_deposits.write','reports.read'
      ]
      WHEN 'FINANCE' THEN ARRAY[
        'company.profile.read','contracts.read','contracts.bill','documents.read','contract_templates.read',
        'financial.read','financial.write','financial.receivable.write','financial.payable.write',
        'financial.receipt.register','financial.payment.register','financial.master_data.write',
        'financial.overdue.write','financial.reconciliation.read','financial.reconciliation.write',
        'financial.renegotiation.write','financial.transfer.write','financial.period.write',
        'recurring.read','recurring.write','security_deposits.write','reports.read'
      ]
      WHEN 'READONLY' THEN ARRAY[
        'company.profile.read','vehicles.read','inspections.read','trackers.read','telemetry.read',
        'drivers.read','documents.read','contracts.read','contract_templates.read','maintenance.read',
        'traffic_tickets.read','tolls.read','insurance.read','financial.read','financial.reconciliation.read',
        'recurring.read','operations.read','reports.read','whatsapp.read'
      ]
      ELSE ARRAY[]::text[]
    END
  ) AS perm
) p
ON CONFLICT (company_id, user_id, permission) DO NOTHING;
