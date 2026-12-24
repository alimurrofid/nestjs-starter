import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { databaseEnv } from '../config/database-env.js';

/**
 * DESTRUCTIVE development helper.
 *
 * Drops the application schemas, recreates them, and replays every migration.
 * Refuses to run against production or a non-local database unless
 * ALLOW_DB_RESET=true is set.
 */
async function main(): Promise<void> {
  const dbHostname = new URL(databaseEnv.DATABASE_URL).hostname
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
  const isLocalDatabase = ['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(
    dbHostname,
  );
  if (
    (databaseEnv.NODE_ENV === 'production' || !isLocalDatabase) &&
    process.env.ALLOW_DB_RESET !== 'true'
  ) {
    throw new Error(
      'Refusing to reset a non-local or production database. Set ALLOW_DB_RESET=true only if this is intentional.',
    );
  }

  const pool = new Pool({
    connectionString: databaseEnv.DATABASE_URL,
    ssl: databaseEnv.DATABASE_SSL
      ? { rejectUnauthorized: databaseEnv.DATABASE_SSL_REJECT_UNAUTHORIZED }
      : undefined,
  });

  try {
    console.log('Dropping schemas: public, drizzle');
    await pool.query('drop schema if exists public cascade');
    await pool.query('drop schema if exists drizzle cascade');
    await pool.query('create schema public');

    const db = drizzle(pool);
    const here = dirname(fileURLToPath(import.meta.url));
    const candidates = [
      join(here, '..', 'database', 'migrations'),
      join(here, '..', '..', 'src', 'database', 'migrations'),
    ];
    const migrationsFolder = candidates.find((path) => existsSync(path));
    if (!migrationsFolder) {
      throw new Error(
        `Migrations folder not found. Tried: ${candidates.join(', ')}`,
      );
    }

    await migrate(db, { migrationsFolder });
    console.log('Fresh migrations applied.');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
