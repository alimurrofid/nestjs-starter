import 'dotenv/config';
import { z } from 'zod';
import {
  booleanFromEnv,
  databaseEnvSchema,
  DEV_DATABASE_URL,
} from './database-env.js';
import { isValidTimeZone } from '../common/utils/time-zone.js';

const DEV_JWT_SECRET = 'dev-only-access-secret-change-me-000000';
const DEV_CSRF_SECRET = 'dev-only-csrf-secret-change-me-00000000';

function isWeakPlaceholderSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    /^0+$/.test(value) ||
    new Set(value).size < 12 ||
    normalized.includes('change-me') ||
    normalized.includes('changeme') ||
    normalized.includes('dev-only') ||
    normalized === 'password' ||
    normalized === 'secret' ||
    normalized === 'example'
  );
}

function normalizeHostname(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '').toLowerCase();
}

function isLocalOrDefaultUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const hostname = normalizeHostname(url.hostname);
    return (
      ['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(hostname) ||
      (url.username === 'postgres' && url.password === 'postgres')
    );
  } catch {
    return true;
  }
}

export const envSchema = databaseEnvSchema
  .extend({
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_NAME: z.string().min(1).default('starter-api'),
    APP_TIME_ZONE: z.string().min(1).default('UTC').refine(isValidTimeZone, {
      message:
        'APP_TIME_ZONE must be a valid IANA time zone (e.g. UTC, Asia/Jakarta).',
    }),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    TRUST_PROXY: booleanFromEnv,

    JWT_ACCESS_SECRET: z.string().min(32).default(DEV_JWT_SECRET),
    CSRF_SECRET: z.string().min(32).default(DEV_CSRF_SECRET),
    ACCESS_TOKEN_TTL: z.string().min(2).default('15m'),
    REFRESH_TOKEN_TTL: z.string().min(2).default('7d'),
    REFRESH_TOKEN_REMEMBER_TTL: z.string().min(2).default('30d'),
    COOKIE_SECURE: booleanFromEnv,
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),

    OBSERVE_APP_KEY: z.string().optional(),
    OBSERVE_APP_SECRET: z.string().optional(),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'log', 'debug', 'verbose'])
      .optional(),
    AUDIT_LOG_DIR: z.string().min(1).default('storage/logs'),
    AUDIT_LOG_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(1)
      .max(3650)
      .default(14),
  })
  .superRefine((value, ctx) => {
    if (value.COOKIE_SAME_SITE === 'none' && !value.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SAME_SITE=none requires COOKIE_SECURE=true.',
      });
    }

    if (value.NODE_ENV !== 'production') return;

    for (const key of ['JWT_ACCESS_SECRET', 'CSRF_SECRET'] as const) {
      const devSecret =
        key === 'JWT_ACCESS_SECRET' ? DEV_JWT_SECRET : DEV_CSRF_SECRET;
      if (value[key] === devSecret) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} is required in production. Use a random secret of at least 32 characters.`,
        });
      } else if (isWeakPlaceholderSecret(value[key])) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} still uses a placeholder value or has insufficient entropy.`,
        });
      }
    }

    if (value.JWT_ACCESS_SECRET === value.CSRF_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['CSRF_SECRET'],
        message: 'CSRF_SECRET must be different from JWT_ACCESS_SECRET.',
      });
    }

    if (
      value.DATABASE_URL === DEV_DATABASE_URL ||
      isLocalOrDefaultUrl(value.DATABASE_URL)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message:
          'DATABASE_URL in production must not point to a local or default database.',
      });
    }

    if (!value.DATABASE_SSL) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_SSL'],
        message: 'DATABASE_SSL must be true in production.',
      });
    }
    if (!value.DATABASE_SSL_REJECT_UNAUTHORIZED) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_SSL_REJECT_UNAUTHORIZED'],
        message:
          'Database TLS certificate verification must be enabled in production.',
      });
    }

    if (!value.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE must be true in production.',
      });
    }

    const origins = value.CORS_ORIGINS.split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    for (const origin of origins) {
      let parsedOrigin: URL;
      try {
        parsedOrigin = new URL(origin);
      } catch {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: 'CORS_ORIGINS must contain valid URLs.',
        });
        break;
      }
      if (parsedOrigin.protocol !== 'https:') {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: 'CORS_ORIGINS in production must use https://.',
        });
        break;
      }
      if (isLocalOrDefaultUrl(origin)) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: 'CORS_ORIGINS in production must not contain local origins.',
        });
        break;
      }
    }
  })
  .transform((value) => ({
    ...value,
    LOG_LEVEL:
      value.LOG_LEVEL ?? (value.NODE_ENV === 'production' ? 'log' : 'debug'),
  }));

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
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(`Duration must be greater than zero: ${value}`);
  }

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
export const refreshTokenSeconds = parseDurationToSeconds(
  env.REFRESH_TOKEN_TTL,
);
export const refreshTokenRememberSeconds = parseDurationToSeconds(
  env.REFRESH_TOKEN_REMEMBER_TTL,
);
