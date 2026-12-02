import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { databaseEnv } from '../config/database-env.js';

async function main(): Promise<void> {
  const pool = new Pool({
    connectionString: databaseEnv.DATABASE_URL,
    ssl: databaseEnv.DATABASE_SSL
      ? { rejectUnauthorized: databaseEnv.DATABASE_SSL_REJECT_UNAUTHORIZED }
      : undefined,
  });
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
  await pool.end();
  console.log('Migrations applied.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
