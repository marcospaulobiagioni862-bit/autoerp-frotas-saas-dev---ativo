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

  // Frota e veículos
  { key: 'vehicles.read', resource: 'vehicles', action: 'read', description: 'Visualizar veículos, CRLV e vistorias' },
  { key: 'vehicles.write', resource: 'vehicles', action: 'write', description: 'Criar, editar e alterar ciclo de vida de veículos' },
  { key: 'trackers.read', resource: 'trackers', action: 'read', description: 'Visualizar rastreadores e telemetria' },
  { key: 'trackers.write', resource: 'trackers', action: 'write', description: 'Gerenciar rastreadores e telemetria' },

  // Motoristas e documentos
  { key: 'drivers.read', resource: 'drivers', action: 'read', description: 'Visualizar motoristas e documentos' },
  { key: 'drivers.write', resource: 'drivers', action: 'write', description: 'Cadastrar e editar motoristas e formulários' },
  { key: 'documents.read', resource: 'documents', action: 'read', description: 'Visualizar documentos e anexos' },
  { key: 'documents.write', resource: 'documents', action: 'write', description: 'Enviar e gerenciar documentos, anexos e IA documental' },

  // Contratos e modelos
  { key: 'contracts.read', resource: 'contracts', action: 'read', description: 'Visualizar contratos, aditivos e assinaturas' },
  { key: 'contracts.write', resource: 'contracts', action: 'write', description: 'Criar, editar, encerrar e assinar contratos' },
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
  { key: 'financial.read', resource: 'financial', action: 'read', description: 'Visualizar lançamentos, inadimplência e conciliação' },
  { key: 'financial.write', resource: 'financial', action: 'write', description: 'Criar/editar lançamentos financeiros, conciliação e cadastros' },
  { key: 'financial.reversal', resource: 'financial', action: 'reversal', description: 'Executar estornos financeiros' },
  { key: 'recurring.read', resource: 'recurring', action: 'read', description: 'Visualizar cobranças recorrentes' },
  { key: 'recurring.write', resource: 'recurring', action: 'write', description: 'Gerenciar cobranças recorrentes' },

  // Relatórios e WhatsApp
  { key: 'reports.read', resource: 'reports', action: 'read', description: 'Visualizar relatórios e sugestões de IA' },
  { key: 'whatsapp.read', resource: 'whatsapp', action: 'read', description: 'Visualizar mensagens e observabilidade WhatsApp' },
  { key: 'whatsapp.write', resource: 'whatsapp', action: 'write', description: 'Operar fluxos e propostas de tarefas WhatsApp' },
] as const;

export const VALID_PERMISSION_KEYS = new Set<string>(PERMISSIONS_CATALOG.map((p) => p.key));

const ALL_READ_PERMISSIONS = PERMISSIONS_CATALOG
  .filter((p) => p.action === 'read' && p.resource !== 'admin.users')
  .map((p) => p.key);

const OPERATIONAL_BASE_PERMISSIONS = [
  'company.profile.read',
  'vehicles.read',
  'vehicles.write',
  'trackers.read',
  'trackers.write',
  'drivers.read',
  'drivers.write',
  'documents.read',
  'documents.write',
  'contracts.read',
  'contracts.write',
  'maintenance.read',
  'maintenance.write',
  'traffic_tickets.read',
  'traffic_tickets.write',
  'tolls.read',
  'tolls.write',
  'insurance.read',
  'insurance.write',
  'reports.read',
  'whatsapp.read',
  'whatsapp.write',
];

const FINANCIAL_BASE_PERMISSIONS = [
  'company.profile.read',
  'contracts.read',
  'documents.read',
  'financial.read',
  'financial.write',
  'recurring.read',
  'recurring.write',
  'security_deposits.write',
  'reports.read',
];

export const ROLE_COMPATIBILITY_GRANTS: Record<string, readonly string[]> = {
  ADMIN: PERMISSIONS_CATALOG.map((p) => p.key),
  MANAGER: PERMISSIONS_CATALOG.map((p) => p.key),
  OPERATIONAL_MANAGER: [
    ...OPERATIONAL_BASE_PERMISSIONS,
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
