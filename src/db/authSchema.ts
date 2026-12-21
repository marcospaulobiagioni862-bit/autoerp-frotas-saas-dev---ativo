import { boolean, index, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { companies, users } from './schema';

export const userCredentials = pgTable('user_credentials', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  companyId: text('company_id'),
  passwordHash: text('password_hash').notNull(),
  passwordUpdatedAt: timestamp('password_updated_at', { mode: 'string' }).notNull().defaultNow(),
}, (table) => ({
  userIndex: index('idx_user_credentials_user').on(table.userId),
}));

export const userCompanyMemberships = pgTable('user_company_memberships', {
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  companyId: text('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  permissions: text('permissions').array(),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { mode: 'string' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).notNull().defaultNow(),
}, (table) => ({
  pk: primaryKey({
    columns: [table.userId, table.companyId],
    name: 'user_company_memberships_pkey',
  }),
  companyIndex: index('idx_ucm_company').on(table.companyId, table.userId),
  userIndex: index('idx_ucm_user').on(table.userId, table.active),
}));

export const authAccessLogs = pgTable('auth_access_logs', {
  id: text('id').primaryKey(),
  companyId: text('company_id').references(() => companies.id, { onDelete: 'set null' }),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  emailTentado: text('email_tentado'),
  resultado: text('resultado').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  correlationId: text('correlation_id'),
  timestamp: timestamp('timestamp', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
}, (table) => ({
  companyTsIndex: index('idx_auth_access_logs_company_ts').on(table.companyId, table.timestamp),
  userTsIndex: index('idx_auth_access_logs_user_ts').on(table.userId, table.timestamp),
  tsIndex: index('idx_auth_access_logs_timestamp').on(table.timestamp),
}));

export type UserCredentialRow = typeof userCredentials.$inferSelect;
export type NewUserCredentialRow = typeof userCredentials.$inferInsert;
export type UserCompanyMembershipRow = typeof userCompanyMemberships.$inferSelect;
export type NewUserCompanyMembershipRow = typeof userCompanyMemberships.$inferInsert;
export type AuthAccessLogRow = typeof authAccessLogs.$inferSelect;
export type NewAuthAccessLogRow = typeof authAccessLogs.$inferInsert;
