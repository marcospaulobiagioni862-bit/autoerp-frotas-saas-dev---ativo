import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { desc, eq, lt, sql } from 'drizzle-orm';
import { db } from '../db/index';
import { users } from '../db/schema';
import { authAccessLogs } from '../db/authSchema';
import { assertNoSecretsInAuditPayload } from './credentialAudit';

/**
 * Politica LGPD aprovada (PH-375): retencao de 180 dias para ip_address,
 * user_agent e email_tentado em auth_access_logs.
 */
export const AUTH_ACCESS_LOG_RETENTION_DAYS = 180;

export type AuthAccessOutcome =
  | 'SUCCESS'
  | 'INVALID_CREDENTIALS'
  | 'INACTIVE_USER'
  | 'UNKNOWN_COMPANY'
  | 'LOGOUT';

const VALID_OUTCOMES = new Set<AuthAccessOutcome>([
  'SUCCESS',
  'INVALID_CREDENTIALS',
  'INACTIVE_USER',
  'UNKNOWN_COMPANY',
  'LOGOUT',
]);

export interface RecordAuthAccessParams {
  companyId?: string | null;
  userId?: string | null;
  emailTentado?: string | null;
  resultado: AuthAccessOutcome;
  ipAddress?: string | null;
  userAgent?: string | null;
  correlationId?: string | null;
  timestamp?: string;
}

export interface AuthAccessLogItem {
  id: string;
  userId: string | null;
  userName: string | null;
  emailAttempted: string | null;
  outcome: AuthAccessOutcome;
  ipAddress: string | null;
  userAgent: string | null;
  correlationId: string | null;
  timestamp: string;
}

export function extractAuthRequestMetadata(req?: Request): {
  ipAddress: string | null;
  userAgent: string | null;
  correlationId: string | null;
} {
  if (!req) {
    return { ipAddress: null, userAgent: null, correlationId: null };
  }

  const forwarded = req.headers?.['x-forwarded-for'];
  const rawIp = typeof forwarded === 'string'
    ? forwarded.split(',')[0].trim()
    : Array.isArray(forwarded) && forwarded.length > 0
      ? String(forwarded[0]).split(',')[0].trim()
      : req.ip || req.socket?.remoteAddress || '';

  const rawUa = typeof req.headers?.['user-agent'] === 'string'
    ? req.headers['user-agent'].trim()
    : '';

  const rawCorrelation =
    (typeof req.requestId === 'string' && req.requestId.trim()) ||
    (typeof req.headers?.['x-request-id'] === 'string' && req.headers['x-request-id'].trim()) ||
    '';

  return {
    ipAddress: rawIp ? rawIp.slice(0, 100) : null,
    userAgent: rawUa ? rawUa.slice(0, 500) : null,
    correlationId: rawCorrelation ? rawCorrelation.slice(0, 128) : null,
  };
}

function sanitizeOptionalText(value: string | null | undefined, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function sanitizeEmail(value: string | null | undefined): string | null {
  const cleaned = sanitizeOptionalText(value, 255);
  return cleaned ? cleaned.toLowerCase() : null;
}

/**
 * Grava evento de acesso (login/logout) em auth_access_logs e, exclusivamente em
 * caso de SUCCESS com userId, atualiza users.last_login_at.
 *
 * BLAST RADIUS ZERO (regra 3.7-e / PH-375):
 * Falhas de auditoria NUNCA propagam excecao nem impedem o fluxo de login/logout.
 * Nunca registra senha ou qualquer derivado criptografico.
 */
export async function recordAuthAccessEvent(
  params: RecordAuthAccessParams,
  dbClient: typeof db = db
): Promise<{ recorded: boolean; lastLoginUpdated: boolean }> {
  if (!VALID_OUTCOMES.has(params.resultado)) {
    console.error('AUTOERP_AUTH_ACCESS_AUDIT_INVALID_OUTCOME', { resultado: params.resultado });
    return { recorded: false, lastLoginUpdated: false };
  }

  const timestamp = params.timestamp || new Date().toISOString();
  const emailTentado = sanitizeEmail(params.emailTentado);
  const ipAddress = sanitizeOptionalText(params.ipAddress, 100);
  const userAgent = sanitizeOptionalText(params.userAgent, 500);
  const correlationId = sanitizeOptionalText(params.correlationId, 128);
  const companyId = sanitizeOptionalText(params.companyId, 128);
  const userId = sanitizeOptionalText(params.userId, 128);

  // Defesa em profundidade (PH-079 / PH-375): nunca persistir hashes/segredos
  try {
    assertNoSecretsInAuditPayload(
      JSON.stringify({ emailTentado, ipAddress, userAgent, correlationId, resultado: params.resultado })
    );
  } catch (secretError) {
    console.error('AUTOERP_AUTH_ACCESS_AUDIT_SECRET_BLOCKED', secretError);
    return { recorded: false, lastLoginUpdated: false };
  }

  let recorded = false;
  let lastLoginUpdated = false;

  try {
    await dbClient.insert(authAccessLogs).values({
      id: randomUUID(),
      companyId,
      userId,
      emailTentado,
      resultado: params.resultado,
      ipAddress,
      userAgent,
      correlationId,
      timestamp,
    });
    recorded = true;
  } catch (error) {
    console.error('AUTOERP_AUTH_ACCESS_AUDIT_INSERT_FAILURE', {
      resultado: params.resultado,
      companyId,
      userId,
      correlationId,
      error,
    });
  }

  if (params.resultado === 'SUCCESS' && userId) {
    try {
      await dbClient
        .update(users)
        .set({ lastLoginAt: timestamp })
        .where(eq(users.id, userId));
      lastLoginUpdated = true;
    } catch (error) {
      console.error('AUTOERP_AUTH_LAST_LOGIN_UPDATE_FAILURE', {
        userId,
        correlationId,
        error,
      });
    }
  }

  return { recorded, lastLoginUpdated };
}

/**
 * Lista historico recente de acessos da empresa autenticada.
 * Isolamento estrito por tenant: somente registros com company_id === companyId.
 */
export async function listCompanyAuthAccessLogs(
  companyId: string,
  limit = 50,
  dbClient: typeof db = db
): Promise<AuthAccessLogItem[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 50)));

  const rows = await dbClient
    .select({
      id: authAccessLogs.id,
      userId: authAccessLogs.userId,
      userName: users.name,
      emailTentado: authAccessLogs.emailTentado,
      resultado: authAccessLogs.resultado,
      ipAddress: authAccessLogs.ipAddress,
      userAgent: authAccessLogs.userAgent,
      correlationId: authAccessLogs.correlationId,
      timestamp: authAccessLogs.timestamp,
    })
    .from(authAccessLogs)
    .leftJoin(users, eq(authAccessLogs.userId, users.id))
    .where(eq(authAccessLogs.companyId, companyId))
    .orderBy(desc(authAccessLogs.timestamp))
    .limit(safeLimit);

  return rows.map((row) => ({
    id: row.id,
    userId: row.userId ?? null,
    userName: row.userName ?? null,
    emailAttempted: row.emailTentado ?? null,
    outcome: (VALID_OUTCOMES.has(row.resultado as AuthAccessOutcome)
      ? row.resultado
      : 'INVALID_CREDENTIALS') as AuthAccessOutcome,
    ipAddress: row.ipAddress ?? null,
    userAgent: row.userAgent ?? null,
    correlationId: row.correlationId ?? null,
    timestamp: String(row.timestamp),
  }));
}

/**
 * Expurgo LGPD de registros com idade superior ao prazo de retencao (padrao: 180 dias).
 */
export async function purgeExpiredAuthAccessLogs(
  retentionDays = AUTH_ACCESS_LOG_RETENTION_DAYS,
  dbClient: typeof db = db
): Promise<number> {
  const safeDays = Math.max(1, Math.floor(Number(retentionDays) || AUTH_ACCESS_LOG_RETENTION_DAYS));
  const cutoffIso = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000).toISOString();

  const deleted = await dbClient
    .delete(authAccessLogs)
    .where(lt(authAccessLogs.timestamp, cutoffIso))
    .returning({ id: authAccessLogs.id });

  return deleted.length;
}
