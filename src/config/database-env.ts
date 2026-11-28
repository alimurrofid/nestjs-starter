import 'dotenv/config';
import { z } from 'zod';

export const booleanFromEnv = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

export const DEV_DATABASE_URL =
  'postgresql://postgres:postgres@localhost:5432/nestjs_starter';

export const databaseEnvSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  DATABASE_URL: z.string().min(1).default(DEV_DATABASE_URL),
  DATABASE_SSL: booleanFromEnv,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
});

const parsed = databaseEnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid database environment configuration');
  console.error(z.flattenError(parsed.error));
  throw new Error('Invalid database environment configuration');
}

export const databaseEnv = parsed.data;
export type DatabaseEnv = typeof databaseEnv;
