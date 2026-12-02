import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { databaseEnv } from '../config/database-env.js';
import * as schema from './schema/index.js';

export type Database = NodePgDatabase<typeof schema>;
export type DbTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];
export type DbExecutor = Database | DbTransaction;

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  readonly pool: Pool;
  readonly db: Database;

  constructor() {
    this.pool = new Pool({
      connectionString: databaseEnv.DATABASE_URL,
      max: databaseEnv.DATABASE_POOL_MAX,
      connectionTimeoutMillis: databaseEnv.DATABASE_CONNECTION_TIMEOUT_MS,
      idleTimeoutMillis: 30_000,
      query_timeout: databaseEnv.DATABASE_QUERY_TIMEOUT_MS,
      statement_timeout: databaseEnv.DATABASE_STATEMENT_TIMEOUT_MS,
      ssl: databaseEnv.DATABASE_SSL
        ? { rejectUnauthorized: databaseEnv.DATABASE_SSL_REJECT_UNAUTHORIZED }
        : undefined,
    });
    this.pool.on('error', (error: unknown) => {
      this.logger.error(
        'Unexpected database pool error',
        error instanceof Error ? error.stack : String(error),
      );
    });
    this.db = drizzle(this.pool, { schema });
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async ping(): Promise<void> {
    await this.pool.query('select 1');
  }
}
