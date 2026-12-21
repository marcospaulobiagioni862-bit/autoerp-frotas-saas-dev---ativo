import { markBusinessError } from './apiErrorPresentation';
export interface AdminUserDto {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string;
  avatarUrl?: string;
  active: boolean;
  permissions: string[];
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AuthAccessOutcomeDto =
  | 'SUCCESS'
  | 'INVALID_CREDENTIALS'
  | 'INACTIVE_USER'
  | 'UNKNOWN_COMPANY'
  | 'LOGOUT';

export interface AuthAccessLogDto {
  id: string;
  userId: string | null;
  userName: string | null;
  emailAttempted: string | null;
  outcome: AuthAccessOutcomeDto;
  ipAddress: string | null;
  userAgent: string | null;
  correlationId: string | null;
  timestamp: string;
}

export interface CreateAdminUserInput {
  name: string;
  email: string;
  role: string;
  permissions?: string[];
  password?: string;
}

export interface UpdateAdminUserInput {
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
  password?: string;
}

type JsonRecord = Record<string, unknown>;

function record(value: unknown): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid user administration response');
  }
  return value as JsonRecord;
}

function parseUser(value: unknown): AdminUserDto {
  const row = record(value);
  if (
    typeof row.id !== 'string' ||
    typeof row.name !== 'string' ||
    typeof row.email !== 'string' ||
    typeof row.role !== 'string' ||
    typeof row.active !== 'boolean' ||
    !Array.isArray(row.permissions) ||
    !row.permissions.every((item) => typeof item === 'string') ||
    typeof row.createdAt !== 'string' ||
    typeof row.updatedAt !== 'string'
  ) {
    throw new Error('Invalid user administration response');
  }
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    active: row.active,
    permissions: [...row.permissions] as string[],
    phone: typeof row.phone === 'string' ? row.phone : undefined,
    avatarUrl: typeof row.avatarUrl === 'string' ? row.avatarUrl : undefined,
    lastLoginAt: typeof row.lastLoginAt === 'string' ? row.lastLoginAt : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const VALID_ACCESS_OUTCOMES = new Set<AuthAccessOutcomeDto>([
  'SUCCESS',
  'INVALID_CREDENTIALS',
  'INACTIVE_USER',
  'UNKNOWN_COMPANY',
  'LOGOUT',
]);

function parseAccessLog(value: unknown): AuthAccessLogDto {
  const row = record(value);
  if (
    typeof row.id !== 'string' ||
    typeof row.outcome !== 'string' ||
    !VALID_ACCESS_OUTCOMES.has(row.outcome as AuthAccessOutcomeDto) ||
    typeof row.timestamp !== 'string'
  ) {
    throw new Error('Invalid access log administration response');
  }
  return {
    id: row.id,
    userId: typeof row.userId === 'string' ? row.userId : null,
    userName: typeof row.userName === 'string' ? row.userName : null,
    emailAttempted: typeof row.emailAttempted === 'string' ? row.emailAttempted : null,
    outcome: row.outcome as AuthAccessOutcomeDto,
    ipAddress: typeof row.ipAddress === 'string' ? row.ipAddress : null,
    userAgent: typeof row.userAgent === 'string' ? row.userAgent : null,
    correlationId: typeof row.correlationId === 'string' ? row.correlationId : null,
    timestamp: row.timestamp,
  };
}

async function request(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(path, { ...init, credentials: 'include' });
  if (!response.ok) {
    let message = `User administration request failed (${response.status})`;
    let exibivel = false;
    try {
      const payload = record(await response.json());
      if (typeof payload.error === 'string') { message = payload.error; exibivel = payload.exibivel === true; }
    } catch {
      // Fail closed: keep transport/status-derived message.
    }
    throw markBusinessError(new Error(message), exibivel);
  }
  return response.json();
}

export class AdminUserClient {
  static async listUsers(): Promise<AdminUserDto[]> {
    const payload = record(await request('/api/admin/users'));
    if (!Array.isArray(payload.items)) throw new Error('Invalid user administration response');
    return payload.items.map(parseUser);
  }

  static async listAccessLogs(limit = 30): Promise<AuthAccessLogDto[]> {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 30)));
    const payload = record(await request(`/api/admin/access-logs?limit=${safeLimit}`));
    if (!Array.isArray(payload.items)) throw new Error('Invalid access log administration response');
    return payload.items.map(parseAccessLog);
  }

  static async setUserActive(id: string, active: boolean): Promise<AdminUserDto> {
    const payload = record(
      await request(`/api/admin/users/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active }),
      })
    );
    return parseUser(payload.item);
  }

  static async updateUserPermissions(
    id: string,
    data: { role: string; permissions: string[] }
  ): Promise<AdminUserDto> {
    const payload = record(
      await request(`/api/admin/users/${encodeURIComponent(id)}/permissions`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
    );
    return parseUser(payload.item);
  }

  static async createUser(data: CreateAdminUserInput): Promise<AdminUserDto> {
    const payload = record(
      await request('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
    );
    return parseUser(payload.item);
  }

  static async updateUser(id: string, data: UpdateAdminUserInput): Promise<AdminUserDto> {
    const payload = record(
      await request(`/api/admin/users/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
    );
    return parseUser(payload.item);
  }
}
