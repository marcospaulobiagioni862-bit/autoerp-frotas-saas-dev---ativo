import * as schema from './schema';
import * as dotenv from 'dotenv';
import { createRequire } from 'module';
import { normalizePostgresConnectionString } from './postgresConnectionString';

const require = createRequire(import.meta.url);
dotenv.config();

let dbInstance: any;

const databaseUrl = process.env.DATABASE_URL?.trim();
const allowEphemeralPglite =
  process.env.ALLOW_EPHEMERAL_PGLITE === 'true' ||
  process.env.USE_PGLITE === 'true';

if (process.env.NODE_ENV === 'production') {
  if (allowEphemeralPglite || !databaseUrl) {
    console.error(
      'FATAL: Production environment requires valid DATABASE_URL and ephemeral PGlite flags (ALLOW_EPHEMERAL_PGLITE/USE_PGLITE) must be false.'
    );
    process.exit(1);
  }
}

if (allowEphemeralPglite) {
  const { PGlite } = require('@electric-sql/pglite');
  const { drizzle } = require('drizzle-orm/pglite');
  const client = new PGlite();
  dbInstance = drizzle(client, { schema });
} else {
  if (!databaseUrl) {
    console.error(
      'FATAL: DATABASE_URL environment variable is required. Refusing silent fallback to ephemeral PGlite; set DATABASE_URL or explicitly opt in with ALLOW_EPHEMERAL_PGLITE=true (non-production only).'
    );
    process.exit(1);
  }
  const { drizzle } = require('drizzle-orm/node-postgres');
  const pgPkg = require('pg');
  const { Pool } = pgPkg;
  const connectionString = normalizePostgresConnectionString(databaseUrl);
  const pool = new Pool({ connectionString });
  dbInstance = drizzle(pool, { schema });
}

export const db = dbInstance;


