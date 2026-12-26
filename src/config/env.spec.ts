import { describe, expect, it } from 'vitest';
import { envSchema } from './env.js';

const VALID_PROD_ENV = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://appuser:S3cure-P@ssw0rd!@db.example.com:5432/app',
  DATABASE_SSL: 'true',
  DATABASE_SSL_REJECT_UNAUTHORIZED: 'true',
  CORS_ORIGINS: 'https://app.example.com',
  JWT_ACCESS_SECRET: 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0',
  CSRF_SECRET: 'Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J3i2H1g0',
  COOKIE_SECURE: 'true',
  COOKIE_SAME_SITE: 'lax',
};

describe('envSchema', () => {
  it('defaults LOG_LEVEL to log in production and debug in development', () => {
    const prod = envSchema.parse(VALID_PROD_ENV);
    expect(prod.LOG_LEVEL).toBe('log');

    const dev = envSchema.parse({ NODE_ENV: 'development' });
    expect(dev.LOG_LEVEL).toBe('debug');
    expect(dev.APP_TIME_ZONE).toBe('UTC');
  });

  it('accepts valid IANA APP_TIME_ZONE values and rejects invalid ones', () => {
    expect(
      envSchema.parse({
        NODE_ENV: 'development',
        APP_TIME_ZONE: 'Asia/Jakarta',
      }).APP_TIME_ZONE,
    ).toBe('Asia/Jakarta');
    expect(
      envSchema.safeParse({
        NODE_ENV: 'development',
        APP_TIME_ZONE: 'Invalid/Zone',
      }).success,
    ).toBe(false);
  });

  it('rejects IPv6 loopback and 0.0.0.0 database URLs in production', () => {
    for (const url of [
      'postgresql://appuser:S3cure-P@ssw0rd!@[::1]:5432/app',
      'postgresql://appuser:S3cure-P@ssw0rd!@0.0.0.0:5432/app',
    ]) {
      const result = envSchema.safeParse({
        ...VALID_PROD_ENV,
        DATABASE_URL: url,
      });
      expect(result.success).toBe(false);
    }
  });

  it('requires https:// and rejects local/IPv6 loopback CORS origins in production', () => {
    for (const origin of [
      'http://app.example.com',
      'https://[::1]:5173',
      'https://0.0.0.0:5173',
      'not-a-url',
    ]) {
      const result = envSchema.safeParse({
        ...VALID_PROD_ENV,
        CORS_ORIGINS: origin,
      });
      expect(result.success).toBe(false);
    }
  });
});
