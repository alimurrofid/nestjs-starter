import 'dotenv/config';
import { z } from 'zod';

const booleanFromEnv = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const DEV_JWT_SECRET = 'dev-only-access-secret-change-me-000000';
const DEV_CSRF_SECRET = 'dev-only-csrf-secret-change-me-00000000';
const DEV_SEED_PASSWORD = 'ChangeMe!12345';
const DEV_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/nestjs_starter';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_NAME: z.string().min(1).default('starter-api'),
    APP_URL: z.url().default('http://localhost:3000'),
    FRONTEND_URL: z.url().default('http://localhost:5173'),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    TRUST_PROXY: booleanFromEnv,

    DATABASE_URL: z.string().min(1).default(DEV_DATABASE_URL),
    DATABASE_SSL: booleanFromEnv,
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),

    JWT_ACCESS_SECRET: z.string().min(32).default(DEV_JWT_SECRET),
    CSRF_SECRET: z.string().min(32).default(DEV_CSRF_SECRET),
    ACCESS_TOKEN_TTL: z.string().min(2).default('15m'),
    REFRESH_TOKEN_TTL: z.string().min(2).default('7d'),
    REFRESH_TOKEN_REMEMBER_TTL: z.string().min(2).default('30d'),
    COOKIE_SECURE: booleanFromEnv,
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    SEED_ADMIN_PASSWORD: z.string().min(12).default(DEV_SEED_PASSWORD),

    OBSERVE_APP_KEY: z.string().optional(),
    OBSERVE_APP_SECRET: z.string().optional(),
    LOG_LEVEL: z.string().default('debug'),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV !== 'production') return;

    const requireOverride = (
      key: 'JWT_ACCESS_SECRET' | 'CSRF_SECRET' | 'SEED_ADMIN_PASSWORD' | 'DATABASE_URL',
      devValue: string,
      hint: string,
    ): void => {
      if (value[key] === devValue) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} wajib diisi untuk production. ${hint}`,
        });
      }
    };

    requireOverride(
      'JWT_ACCESS_SECRET',
      DEV_JWT_SECRET,
      'Gunakan secret acak minimal 32 karakter.',
    );
    requireOverride(
      'CSRF_SECRET',
      DEV_CSRF_SECRET,
      'Gunakan secret acak minimal 32 karakter.',
    );
    requireOverride(
      'SEED_ADMIN_PASSWORD',
      DEV_SEED_PASSWORD,
      'Jangan memakai password seed default.',
    );
    requireOverride('DATABASE_URL', DEV_DATABASE_URL, 'Arahkan ke database production.');

    if (!value.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE wajib true untuk production.',
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration');
  console.error(z.flattenError(parsed.error));
  throw new Error('Invalid environment configuration');
}

export const env = parsed.data;
export type Env = typeof env;

export const isProduction = env.NODE_ENV === 'production';
export const corsOrigins = env.CORS_ORIGINS.split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export function parseDurationToSeconds(value: string): number {
  const match = /^(\d+)([smhd])?$/i.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid duration: ${value}`);
  }

  const amount = Number(match[1]);
  const unit = (match[2] ?? 's').toLowerCase();

  switch (unit) {
    case 's':
      return amount;
    case 'm':
      return amount * 60;
    case 'h':
      return amount * 60 * 60;
    case 'd':
      return amount * 60 * 60 * 24;
    default:
      throw new Error(`Invalid duration unit: ${unit}`);
  }
}

export const accessTokenSeconds = parseDurationToSeconds(env.ACCESS_TOKEN_TTL);
export const refreshTokenSeconds = parseDurationToSeconds(env.REFRESH_TOKEN_TTL);
export const refreshTokenRememberSeconds = parseDurationToSeconds(env.REFRESH_TOKEN_REMEMBER_TTL);

if (env.COOKIE_SAME_SITE === 'none' && !env.COOKIE_SECURE) {
  throw new Error('COOKIE_SAME_SITE=none requires COOKIE_SECURE=true');
}
