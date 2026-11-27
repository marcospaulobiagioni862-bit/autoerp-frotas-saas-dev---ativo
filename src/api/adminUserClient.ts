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
  createdAt: string;
  updatedAt: string;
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
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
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
