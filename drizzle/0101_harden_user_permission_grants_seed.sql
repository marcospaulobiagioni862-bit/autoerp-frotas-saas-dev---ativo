-- Hardening do seed de user_permission_grants (AUTOERP-31):
-- Gerado a partir de src/server/permissionsCatalog.ts (ROLE_COMPATIBILITY_GRANTS).
-- Nao editar manualmente; para regenerar execute: npm run generate:permission-seed
-- 1. Remove integralmente os grants semeados pelo 0098 para impedir sobrescrita de
--    permissoes explicitas (inclusive array vazio '{}') e grants do ramo ELSE permissivo.
-- 2. Preserva grants explicitos quando permissions IS NOT NULL e nao-vazio.
-- 3. Semeia por papel (apenas quando permissions IS NULL) usando ROLE_COMPATIBILITY_GRANTS.

DELETE FROM user_permission_grants
WHERE granted_by = 'migration_0098_seed';

INSERT INTO user_permission_grants (id, company_id, user_id, permission, granted_by)
SELECT
  md5(src.company_id || ':' || src.user_id || ':' || p.perm),
  src.company_id,
  src.user_id,
  p.perm,
  'migration_0101_seed'
FROM (
  SELECT
    m.company_id,
    m.user_id,
    m.permissions
  FROM user_company_memberships m
  WHERE m.active = true
  UNION ALL
  SELECT
    u.company_id,
    u.id AS user_id,
    u.permissions
  FROM users u
  WHERE NOT EXISTS (
    SELECT 1
    FROM user_company_memberships m
    WHERE m.user_id = u.id
      AND m.company_id = u.company_id
  )
) src
CROSS JOIN LATERAL unnest(src.permissions) AS p(perm)
WHERE src.permissions IS NOT NULL
  AND cardinality(src.permissions) > 0
  AND btrim(p.perm) <> ''
ON CONFLICT (company_id, user_id, permission) DO NOTHING;

INSERT INTO user_permission_grants (id, company_id, user_id, permission, granted_by)
SELECT
  md5(src.company_id || ':' || src.user_id || ':' || p.perm),
  src.company_id,
  src.user_id,
  p.perm,
  'migration_0101_seed'
FROM (
  SELECT
    m.company_id,
    m.user_id,
    m.role
  FROM user_company_memberships m
  WHERE m.active = true
    AND m.permissions IS NULL
  UNION ALL
  SELECT
    u.company_id,
    u.id AS user_id,
    u.role
  FROM users u
  WHERE u.permissions IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM user_company_memberships m
      WHERE m.user_id = u.id
        AND m.company_id = u.company_id
    )
) src
CROSS JOIN LATERAL (
  SELECT unnest(
    CASE upper(src.role)
      WHEN 'ADMIN' THEN ARRAY[
        'admin.users.read',
        'admin.users.write',
        'company.profile.read',
        'company.profile.write',
        'vehicles.read',
        'vehicles.write',
        'vehicles.change_status',
        'vehicles.record_km',
        'vehicles.archive',
        'vehicles.delete',
        'inspections.read',
        'inspections.write',
        'trackers.read',
        'trackers.write',
        'telemetry.read',
        'telemetry.ingest',
        'telemetry.review',
        'drivers.read',
        'drivers.write',
        'drivers.health.read',
        'drivers.health.write',
        'documents.read',
        'documents.write',
        'contracts.read',
        'contracts.write',
        'contracts.sign',
        'contracts.close',
        'contracts.cancel',
        'contracts.archive',
        'contracts.bill',
        'contract_templates.read',
        'contract_templates.write',
        'security_deposits.write',
        'maintenance.read',
        'maintenance.write',
        'traffic_tickets.read',
        'traffic_tickets.write',
        'tolls.read',
        'tolls.write',
        'insurance.read',
        'insurance.write',
        'financial.read',
        'financial.write',
        'financial.receivable.write',
        'financial.payable.write',
        'financial.receipt.register',
        'financial.payment.register',
        'financial.master_data.write',
        'financial.overdue.write',
        'financial.reconciliation.read',
        'financial.reconciliation.write',
        'financial.renegotiation.write',
        'financial.transfer.write',
        'financial.period.write',
        'financial.reversal',
        'recurring.read',
        'recurring.write',
        'operations.read',
        'operations.write',
        'reports.read',
        'reports.ai.review',
        'whatsapp.read',
        'whatsapp.write'
      ]
      WHEN 'MANAGER' THEN ARRAY[
        'admin.users.read',
        'admin.users.write',
        'company.profile.read',
        'company.profile.write',
        'vehicles.read',
        'vehicles.write',
        'vehicles.change_status',
        'vehicles.record_km',
        'vehicles.archive',
        'inspections.read',
        'inspections.write',
        'trackers.read',
        'trackers.write',
        'telemetry.read',
        'telemetry.ingest',
        'telemetry.review',
        'drivers.read',
        'drivers.write',
        'drivers.health.read',
        'drivers.health.write',
        'documents.read',
        'documents.write',
        'contracts.read',
        'contracts.write',
        'contracts.sign',
        'contracts.close',
        'contracts.cancel',
        'contracts.archive',
        'contracts.bill',
        'contract_templates.read',
        'contract_templates.write',
        'security_deposits.write',
        'maintenance.read',
        'maintenance.write',
        'traffic_tickets.read',
        'traffic_tickets.write',
        'tolls.read',
        'tolls.write',
        'insurance.read',
        'insurance.write',
        'financial.read',
        'financial.write',
        'financial.receivable.write',
        'financial.payable.write',
        'financial.receipt.register',
        'financial.payment.register',
        'financial.master_data.write',
        'financial.overdue.write',
        'financial.reconciliation.read',
        'financial.reconciliation.write',
        'financial.renegotiation.write',
        'financial.transfer.write',
        'financial.period.write',
        'financial.reversal',
        'recurring.read',
        'recurring.write',
        'operations.read',
        'operations.write',
        'reports.read',
        'reports.ai.review',
        'whatsapp.read',
        'whatsapp.write'
      ]
      WHEN 'OPERATIONAL_MANAGER' THEN ARRAY[
        'company.profile.read',
        'vehicles.read',
        'vehicles.write',
        'vehicles.change_status',
        'vehicles.record_km',
        'inspections.read',
        'inspections.write',
        'trackers.read',
        'trackers.write',
        'telemetry.read',
        'telemetry.ingest',
        'telemetry.review',
        'drivers.read',
        'drivers.write',
        'documents.read',
        'documents.write',
        'contracts.read',
        'contracts.write',
        'contract_templates.read',
        'maintenance.read',
        'maintenance.write',
        'traffic_tickets.read',
        'traffic_tickets.write',
        'tolls.read',
        'tolls.write',
        'insurance.read',
        'insurance.write',
        'operations.read',
        'operations.write',
        'reports.read',
        'reports.ai.review',
        'whatsapp.read',
        'whatsapp.write',
        'vehicles.archive',
        'drivers.health.read',
        'drivers.health.write',
        'contracts.sign',
        'contracts.close',
        'contracts.cancel',
        'contracts.archive',
        'contracts.bill',
        'contract_templates.write'
      ]
      WHEN 'OPERATIONAL' THEN ARRAY[
        'company.profile.read',
        'vehicles.read',
        'vehicles.write',
        'vehicles.change_status',
        'vehicles.record_km',
        'inspections.read',
        'inspections.write',
        'trackers.read',
        'trackers.write',
        'telemetry.read',
        'telemetry.ingest',
        'telemetry.review',
        'drivers.read',
        'drivers.write',
        'documents.read',
        'documents.write',
        'contracts.read',
        'contracts.write',
        'contract_templates.read',
        'maintenance.read',
        'maintenance.write',
        'traffic_tickets.read',
        'traffic_tickets.write',
        'tolls.read',
        'tolls.write',
        'insurance.read',
        'insurance.write',
        'operations.read',
        'operations.write',
        'reports.read',
        'reports.ai.review',
        'whatsapp.read',
        'whatsapp.write'
      ]
      WHEN 'FINANCIAL_MANAGER' THEN ARRAY[
        'company.profile.read',
        'contracts.read',
        'contracts.bill',
        'contract_templates.read',
        'documents.read',
        'financial.read',
        'financial.write',
        'financial.receivable.write',
        'financial.payable.write',
        'financial.receipt.register',
        'financial.payment.register',
        'financial.master_data.write',
        'financial.overdue.write',
        'financial.reconciliation.read',
        'financial.reconciliation.write',
        'financial.renegotiation.write',
        'financial.transfer.write',
        'financial.period.write',
        'recurring.read',
        'recurring.write',
        'security_deposits.write',
        'reports.read',
        'financial.reversal'
      ]
      WHEN 'FINANCIAL' THEN ARRAY[
        'company.profile.read',
        'contracts.read',
        'contracts.bill',
        'contract_templates.read',
        'documents.read',
        'financial.read',
        'financial.write',
        'financial.receivable.write',
        'financial.payable.write',
        'financial.receipt.register',
        'financial.payment.register',
        'financial.master_data.write',
        'financial.overdue.write',
        'financial.reconciliation.read',
        'financial.reconciliation.write',
        'financial.renegotiation.write',
        'financial.transfer.write',
        'financial.period.write',
        'recurring.read',
        'recurring.write',
        'security_deposits.write',
        'reports.read'
      ]
      WHEN 'FINANCE' THEN ARRAY[
        'company.profile.read',
        'contracts.read',
        'contracts.bill',
        'contract_templates.read',
        'documents.read',
        'financial.read',
        'financial.write',
        'financial.receivable.write',
        'financial.payable.write',
        'financial.receipt.register',
        'financial.payment.register',
        'financial.master_data.write',
        'financial.overdue.write',
        'financial.reconciliation.read',
        'financial.reconciliation.write',
        'financial.renegotiation.write',
        'financial.transfer.write',
        'financial.period.write',
        'recurring.read',
        'recurring.write',
        'security_deposits.write',
        'reports.read'
      ]
      WHEN 'READONLY' THEN ARRAY[
        'company.profile.read',
        'vehicles.read',
        'inspections.read',
        'trackers.read',
        'telemetry.read',
        'drivers.read',
        'documents.read',
        'contracts.read',
        'contract_templates.read',
        'maintenance.read',
        'traffic_tickets.read',
        'tolls.read',
        'insurance.read',
        'financial.read',
        'financial.reconciliation.read',
        'recurring.read',
        'operations.read',
        'reports.read',
        'whatsapp.read'
      ]
      ELSE ARRAY[]::text[]
    END
  ) AS perm
) p
ON CONFLICT (company_id, user_id, permission) DO NOTHING;
