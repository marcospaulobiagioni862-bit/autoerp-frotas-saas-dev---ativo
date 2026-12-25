export interface PermissionCatalogEntry {
  key: string;
  resource: string;
  action: string;
  description: string;
}

export const PERMISSIONS_CATALOG: readonly PermissionCatalogEntry[] = [
  // Administração e usuários
  { key: 'admin.users.read', resource: 'admin.users', action: 'read', description: 'Listar usuários e logs de acesso' },
  { key: 'admin.users.write', resource: 'admin.users', action: 'write', description: 'Criar, editar, ativar/desativar usuários e gerenciar grants' },
  { key: 'company.profile.read', resource: 'company.profile', action: 'read', description: 'Visualizar perfil da empresa' },
  { key: 'company.profile.write', resource: 'company.profile', action: 'write', description: 'Editar perfil da empresa' },

  // Frota, veículos, vistorias, rastreadores e telemetria
  { key: 'vehicles.read', resource: 'vehicles', action: 'read', description: 'Visualizar veículos, CRLV e vistorias' },
  { key: 'vehicles.write', resource: 'vehicles', action: 'write', description: 'Cadastrar e editar veículos' },
  { key: 'vehicles.change_status', resource: 'vehicles', action: 'change_status', description: 'Alterar status operacional de veículos' },
  { key: 'vehicles.record_km', resource: 'vehicles', action: 'record_km', description: 'Registrar leituras de odômetro / KM' },
  { key: 'vehicles.archive', resource: 'vehicles', action: 'archive', description: 'Arquivar e restaurar veículos' },
  { key: 'vehicles.delete', resource: 'vehicles', action: 'delete', description: 'Excluir definitivamente veículos sem histórico' },
  { key: 'inspections.read', resource: 'inspections', action: 'read', description: 'Visualizar vistorias de veículos' },
  { key: 'inspections.write', resource: 'inspections', action: 'write', description: 'Realizar vistorias de entrega e devolução' },
  { key: 'trackers.read', resource: 'trackers', action: 'read', description: 'Visualizar rastreadores' },
  { key: 'trackers.write', resource: 'trackers', action: 'write', description: 'Gerenciar rastreadores' },
  { key: 'telemetry.read', resource: 'telemetry', action: 'read', description: 'Visualizar telemetria e scorecards' },
  { key: 'telemetry.ingest', resource: 'telemetry', action: 'ingest', description: 'Ingerir eventos de telemetria' },
  { key: 'telemetry.review', resource: 'telemetry', action: 'review', description: 'Revisar alertas de telemetria' },

  // Motoristas e documentos
  { key: 'drivers.read', resource: 'drivers', action: 'read', description: 'Visualizar motoristas e documentos' },
  { key: 'drivers.write', resource: 'drivers', action: 'write', description: 'Cadastrar e editar motoristas e formulários' },
  { key: 'drivers.health.read', resource: 'drivers.health', action: 'read', description: 'Visualizar dados sensíveis de saúde do motorista (LGPD)' },
  { key: 'drivers.health.write', resource: 'drivers.health', action: 'write', description: 'Editar dados sensíveis de saúde do motorista (LGPD)' },
  { key: 'documents.read', resource: 'documents', action: 'read', description: 'Visualizar documentos e anexos' },
  { key: 'documents.write', resource: 'documents', action: 'write', description: 'Enviar e gerenciar documentos, anexos e IA documental' },

  // Contratos e modelos
  { key: 'contracts.read', resource: 'contracts', action: 'read', description: 'Visualizar contratos, aditivos e assinaturas' },
  { key: 'contracts.write', resource: 'contracts', action: 'write', description: 'Criar, editar, ativar, suspender e retomar contratos' },
  { key: 'contracts.sign', resource: 'contracts', action: 'sign', description: 'Gerar PDF oficial e registrar assinatura de contratos' },
  { key: 'contracts.close', resource: 'contracts', action: 'close', description: 'Encerrar contratos ativos' },
  { key: 'contracts.cancel', resource: 'contracts', action: 'cancel', description: 'Cancelar contratos' },
  { key: 'contracts.archive', resource: 'contracts', action: 'archive', description: 'Arquivar contratos' },
  { key: 'contracts.bill', resource: 'contracts', action: 'bill', description: 'Faturar contratos e conciliar cobrança contratual' },
  { key: 'contract_templates.read', resource: 'contract_templates', action: 'read', description: 'Visualizar modelos de contrato' },
  { key: 'contract_templates.write', resource: 'contract_templates', action: 'write', description: 'Gerenciar modelos de contrato' },
  { key: 'security_deposits.write', resource: 'security_deposits', action: 'write', description: 'Gerenciar cauções de contratos' },

  // Manutenção e estoque
  { key: 'maintenance.read', resource: 'maintenance', action: 'read', description: 'Visualizar ordens de serviço, planos preventivos e SLA' },
  { key: 'maintenance.write', resource: 'maintenance', action: 'write', description: 'Criar e atualizar manutenções, peças e planos preventivos' },

  // Multas, pedágios e seguros
  { key: 'traffic_tickets.read', resource: 'traffic_tickets', action: 'read', description: 'Visualizar multas e notificações' },
  { key: 'traffic_tickets.write', resource: 'traffic_tickets', action: 'write', description: 'Gerenciar multas, indicações de condutor e workflows' },
  { key: 'tolls.read', resource: 'tolls', action: 'read', description: 'Visualizar passagens de pedágio e alertas' },
  { key: 'tolls.write', resource: 'tolls', action: 'write', description: 'Gerenciar passagens de pedágio' },
  { key: 'insurance.read', resource: 'insurance', action: 'read', description: 'Visualizar apólices e alertas de seguro' },
  { key: 'insurance.write', resource: 'insurance', action: 'write', description: 'Gerenciar apólices de seguro' },

  // Financeiro e recorrência
  { key: 'financial.read', resource: 'financial', action: 'read', description: 'Visualizar lançamentos, inadimplência e relatórios financeiros' },
  { key: 'financial.write', resource: 'financial', action: 'write', description: 'Permissão ampla de escrita financeira (legado/compatibilidade)' },
  { key: 'financial.receivable.write', resource: 'financial.receivable', action: 'write', description: 'Criar, editar e cancelar contas a receber' },
  { key: 'financial.payable.write', resource: 'financial.payable', action: 'write', description: 'Criar, editar e cancelar contas a pagar' },
  { key: 'financial.receipt.register', resource: 'financial.receipt', action: 'register', description: 'Registrar recebimentos' },
  { key: 'financial.payment.register', resource: 'financial.payment', action: 'register', description: 'Registrar pagamentos' },
  { key: 'financial.master_data.write', resource: 'financial.master_data', action: 'write', description: 'Gerenciar contas, formas de pagamento e categorias financeiras' },
  { key: 'financial.overdue.write', resource: 'financial.overdue', action: 'write', description: 'Processar encargos de mora e configurar regras' },
  { key: 'financial.reconciliation.read', resource: 'financial.reconciliation', action: 'read', description: 'Visualizar conciliação bancária' },
  { key: 'financial.reconciliation.write', resource: 'financial.reconciliation', action: 'write', description: 'Executar conciliação bancária' },
  { key: 'financial.renegotiation.write', resource: 'financial.renegotiation', action: 'write', description: 'Renegociar obrigações financeiras' },
  { key: 'financial.transfer.write', resource: 'financial.transfer', action: 'write', description: 'Transferir saldos entre contas financeiras' },
  { key: 'financial.period.write', resource: 'financial.period', action: 'write', description: 'Fechar e reabrir períodos financeiros' },
  { key: 'financial.reversal', resource: 'financial', action: 'reversal', description: 'Executar estornos financeiros' },
  { key: 'recurring.read', resource: 'recurring', action: 'read', description: 'Visualizar cobranças recorrentes e notificações' },
  { key: 'recurring.write', resource: 'recurring', action: 'write', description: 'Gerenciar cobranças recorrentes' },

  // Operações, relatórios e WhatsApp
  { key: 'operations.read', resource: 'operations', action: 'read', description: 'Visualizar tarefas, incidentes e cockpit executivo' },
  { key: 'operations.write', resource: 'operations', action: 'write', description: 'Criar e operar tarefas e incidentes operacionais' },
  { key: 'reports.read', resource: 'reports', action: 'read', description: 'Visualizar relatórios' },
  { key: 'reports.ai.review', resource: 'reports.ai', action: 'review', description: 'Gerar e revisar sugestões de IA em relatórios' },
  { key: 'whatsapp.read', resource: 'whatsapp', action: 'read', description: 'Visualizar mensagens e observabilidade WhatsApp' },
  { key: 'whatsapp.write', resource: 'whatsapp', action: 'write', description: 'Operar fluxos e propostas de tarefas WhatsApp' },
] as const;

export const VALID_PERMISSION_KEYS = new Set<string>(PERMISSIONS_CATALOG.map((p) => p.key));

/**
 * Mapeamento explícito entre chaves legadas (ex.: UserPermissionsModal / AUTOERP-59)
 * e as chaves canônicas recurso.acao do catálogo.
 */
export const LEGACY_PERMISSION_ALIASES: Record<string, readonly string[]> = {
  MANAGE_USERS: ['admin.users.read', 'admin.users.write'],
  MANAGE_TENANT: ['company.profile.read', 'company.profile.write'],

  VIEW_VEHICLE: ['vehicles.read'],
  CREATE_VEHICLE: ['vehicles.write'],
  EDIT_VEHICLE: ['vehicles.write'],
  CHANGE_VEHICLE_STATUS: ['vehicles.change_status'],
  RECORD_KM: ['vehicles.record_km'],
  RECORD_VEHICLE_KM: ['vehicles.record_km'],
  ARCHIVE_VEHICLE: ['vehicles.archive'],
  DELETE_VEHICLE: ['vehicles.delete'],

  VIEW_INSPECTION: ['inspections.read'],
  CREATE_INSPECTION: ['inspections.write'],

  VIEW_TRACKER: ['trackers.read'],
  MUTATE_TRACKER: ['trackers.write'],
  VIEW_TELEMETRY: ['telemetry.read'],
  INGEST_TELEMETRY: ['telemetry.ingest'],
  REVIEW_TELEMETRY: ['telemetry.review'],

  VIEW_DRIVER: ['drivers.read'],
  CREATE_DRIVER: ['drivers.write'],
  EDIT_DRIVER: ['drivers.write'],
  CHANGE_DRIVER_STATUS: ['drivers.write'],
  ARCHIVE_DRIVER: ['drivers.write'],
  VIEW_DRIVER_HEALTH: ['drivers.health.read'],
  EDIT_DRIVER_HEALTH: ['drivers.health.write'],

  VIEW_DOCUMENT: ['documents.read'],
  CREATE_DOCUMENT: ['documents.write'],
  ARCHIVE_DOCUMENT: ['documents.write'],
  RESTORE_DOCUMENT: ['documents.write'],
  VERSION_DOCUMENT: ['documents.write'],
  MUTATE_DOCUMENT: ['documents.write'],
  PROCESS_DOCUMENT_AI: ['documents.write'],
  VIEW_ATTACHMENT: ['documents.read'],
  CREATE_ATTACHMENT: ['documents.write'],
  ARCHIVE_ATTACHMENT: ['documents.write'],
  RESTORE_ATTACHMENT: ['documents.write'],
  DELETE_ATTACHMENT: ['documents.write'],

  VIEW_CONTRACT: ['contracts.read'],
  CREATE_CONTRACT: ['contracts.write'],
  EDIT_CONTRACT: ['contracts.write'],
  ACTIVATE_CONTRACT: ['contracts.write'],
  SUSPEND_CONTRACT: ['contracts.write'],
  RESUME_CONTRACT: ['contracts.write'],
  SIGN_CONTRACT: ['contracts.sign'],
  CLOSE_CONTRACT: ['contracts.close'],
  CANCEL_CONTRACT: ['contracts.cancel'],
  ARCHIVE_CONTRACT: ['contracts.archive'],
  BILL_CONTRACT: ['contracts.bill'],
  VIEW_CONTRACT_ARTIFACT: ['contracts.read'],
  GENERATE_CONTRACT_PDF: ['contracts.sign'],
  GENERATE_CONTRACT_DOCX: ['contracts.sign'],
  REGISTER_CONTRACT_SIGNATURE_EVIDENCE: ['contracts.sign'],
  REGISTER_CONTRACT_REVIEWED_FINAL_PDF: ['contracts.sign'],
  RECONCILE_CONTRACT_FINANCE: ['contracts.bill'],

  VIEW_CONTRACT_TEMPLATE: ['contract_templates.read'],
  MANAGE_CONTRACT_TEMPLATE: ['contract_templates.write'],

  VIEW_MAINTENANCE: ['maintenance.read'],
  MUTATE_MAINTENANCE: ['maintenance.write'],

  VIEW_TRAFFIC_TICKET: ['traffic_tickets.read'],
  TRAFFIC_TICKET_WRITE: ['traffic_tickets.write'],
  TOLL_PASSAGE_WRITE: ['tolls.write'],
  INSURANCE_WRITE: ['insurance.write'],

  VIEW_FINANCE: ['financial.read'],
  VIEW_FINANCIAL: ['financial.read'],
  BANK_RECONCILIATION_VIEW: ['financial.reconciliation.read'],
  RECEIPT_REGISTER: ['financial.receipt.register'],
  PAYMENT_REGISTER: ['financial.payment.register'],
  RECEIVABLE_MUTATE: ['financial.receivable.write'],
  RECEIVABLE_CREATE: ['financial.receivable.write'],
  RECEIVABLE_CANCEL: ['financial.receivable.write'],
  PAYABLE_MUTATE: ['financial.payable.write'],
  PAYABLE_CREATE: ['financial.payable.write'],
  PAYABLE_CANCEL: ['financial.payable.write'],
  FINANCIAL_MASTER_DATA_MANAGE: ['financial.master_data.write'],
  FINANCIAL_OVERDUE_PROCESS: ['financial.overdue.write'],
  FINANCIAL_LATE_CHARGE_RULE_MANAGE: ['financial.overdue.write'],
  BANK_RECONCILIATION_MATCH: ['financial.reconciliation.write'],
  BANK_RECONCILIATION_UNMATCH: ['financial.reconciliation.write'],
  BANK_RECONCILIATION_IGNORE: ['financial.reconciliation.write'],
  FINANCIAL_RENEGOTIATION: ['financial.renegotiation.write'],
  FINANCIAL_TRANSFER: ['financial.transfer.write'],
  FINANCIAL_PERIOD_CLOSE: ['financial.period.write'],
  FINANCIAL_PERIOD_REOPEN: ['financial.period.write'],
  FINANCIAL_REVERSAL: ['financial.reversal'],
  FINANCE_WRITE: ['financial.write'],

  VIEW_RECURRING: ['recurring.read'],
  MUTATE_RECURRING: ['recurring.write'],
  VIEW_NOTIFICATIONS: ['recurring.read'],
  READ_NOTIFICATIONS: ['recurring.read'],

  OPERATIONS_READ: ['operations.read'],
  OPERATIONS_WRITE: ['operations.write'],
  REVIEW_REPORT_AI: ['reports.ai.review'],
  MANAGE_WHATSAPP: ['whatsapp.read', 'whatsapp.write'],
};

/**
 * Implicações de escrita/sub-ações seguras (escrita inclui leitura;
 * escrita de veículos cobre status/km mas NÃO cobre arquivamento/exclusão).
 */
export const PERMISSION_IMPLICATIONS: Record<string, readonly string[]> = {
  'admin.users.write': ['admin.users.read'],
  'company.profile.write': ['company.profile.read'],
  'vehicles.write': ['vehicles.read', 'vehicles.change_status', 'vehicles.record_km'],
  'inspections.write': ['inspections.read'],
  'trackers.write': ['trackers.read'],
  'telemetry.ingest': ['telemetry.read'],
  'telemetry.review': ['telemetry.read'],
  'drivers.write': ['drivers.read'],
  'drivers.health.write': ['drivers.health.read'],
  'documents.write': ['documents.read'],
  'contracts.write': ['contracts.read'],
  'contract_templates.write': ['contract_templates.read'],
  'maintenance.write': ['maintenance.read'],
  'traffic_tickets.write': ['traffic_tickets.read'],
  'tolls.write': ['tolls.read'],
  'insurance.write': ['insurance.read'],
  'financial.write': [
    'financial.read',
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
  ],
  'financial.receivable.write': ['financial.read'],
  'financial.payable.write': ['financial.read'],
  'financial.receipt.register': ['financial.read'],
  'financial.payment.register': ['financial.read'],
  'financial.master_data.write': ['financial.read'],
  'financial.overdue.write': ['financial.read'],
  'financial.reconciliation.write': ['financial.reconciliation.read', 'financial.read'],
  'financial.renegotiation.write': ['financial.read'],
  'financial.transfer.write': ['financial.read'],
  'financial.period.write': ['financial.read'],
  'financial.reversal': ['financial.read'],
  'recurring.write': ['recurring.read'],
  'operations.write': ['operations.read'],
  'reports.ai.review': ['reports.read'],
  'whatsapp.write': ['whatsapp.read'],
};

const ALL_READ_PERMISSIONS = PERMISSIONS_CATALOG
  .filter((p) => p.action === 'read' && p.resource !== 'admin.users' && p.resource !== 'drivers.health')
  .map((p) => p.key);

const OPERATIONAL_BASE_PERMISSIONS = [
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
];

const FINANCIAL_BASE_PERMISSIONS = [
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
];

export const ROLE_COMPATIBILITY_GRANTS: Record<string, readonly string[]> = {
  ADMIN: PERMISSIONS_CATALOG.map((p) => p.key),
  MANAGER: PERMISSIONS_CATALOG.filter((p) => p.key !== 'vehicles.delete').map((p) => p.key),
  OPERATIONAL_MANAGER: [
    ...OPERATIONAL_BASE_PERMISSIONS,
    'vehicles.archive',
    'drivers.health.read',
    'drivers.health.write',
    'contracts.sign',
    'contracts.close',
    'contracts.cancel',
    'contracts.archive',
    'contracts.bill',
    'contract_templates.write',
  ],
  OPERATIONAL: OPERATIONAL_BASE_PERMISSIONS,
  FINANCIAL_MANAGER: [
    ...FINANCIAL_BASE_PERMISSIONS,
    'financial.reversal',
  ],
  FINANCIAL: FINANCIAL_BASE_PERMISSIONS,
  FINANCE: FINANCIAL_BASE_PERMISSIONS,
  READONLY: ALL_READ_PERMISSIONS,
};

export function getCompatibilityGrantsForRole(role: string | null | undefined): string[] {
  const normalized = String(role || '').trim().toUpperCase();
  const grants = ROLE_COMPATIBILITY_GRANTS[normalized];
  return grants ? [...grants] : [];
}

export function expandPermissionToken(token: string): string[] {
  const clean = token.trim();
  if (!clean) return [];
  const result = new Set<string>([clean]);
  const direct = LEGACY_PERMISSION_ALIASES[clean] || [];
  for (const mapped of direct) {
    result.add(mapped);
  }
  for (const item of Array.from(result)) {
    const implied = PERMISSION_IMPLICATIONS[item];
    if (implied) {
      for (const target of implied) result.add(target);
    }
  }
  return Array.from(result);
}
