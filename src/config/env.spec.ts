import { describe, expect, it } from 'vitest';
import { envSchema, parseDurationToSeconds } from './env.js';

function issueMessages(input: Record<string, unknown>): string[] {
  const result = envSchema.safeParse(input);
  expect(result.success).toBe(false);
  if (result.success) {
    return [];
  }
  return result.error.issues.map(
    (issue) => `${issue.path.join('.')}: ${issue.message}`,
  );
}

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

  it('accepts multiple comma-separated https CORS origins and trims whitespace', () => {
    const parsed = envSchema.parse({
      ...VALID_PROD_ENV,
      CORS_ORIGINS: ' https://app.example.com , https://admin.example.com , ',
    });
    expect(parsed.CORS_ORIGINS).toBe(
      ' https://app.example.com , https://admin.example.com , ',
    );
  });

  it('requires secure cookies when SameSite is none', () => {
    expect(
      envSchema.safeParse({
        NODE_ENV: 'development',
        COOKIE_SAME_SITE: 'none',
        COOKIE_SECURE: 'false',
      }).success,
    ).toBe(false);
    expect(
      issueMessages({
        NODE_ENV: 'development',
        COOKIE_SAME_SITE: 'none',
        COOKIE_SECURE: 'false',
      }),
    ).toContain(
      'COOKIE_SECURE: COOKIE_SAME_SITE=none requires COOKIE_SECURE=true.',
    );

    expect(
      envSchema.safeParse({
        NODE_ENV: 'development',
        COOKIE_SAME_SITE: 'none',
        COOKIE_SECURE: 'true',
      }).success,
    ).toBe(true);
  });

  it('rejects default secrets, weak placeholder secrets, and shared secrets in production', () => {
    const defaultSecretIssues = issueMessages({
      ...VALID_PROD_ENV,
      JWT_ACCESS_SECRET: 'dev-only-access-secret-change-me-000000',
      CSRF_SECRET: 'dev-only-csrf-secret-change-me-00000000',
    });
    expect(
      defaultSecretIssues.some((message) =>
        message.includes('JWT_ACCESS_SECRET is required in production'),
      ),
    ).toBe(true);
    expect(
      defaultSecretIssues.some((message) =>
        message.includes('CSRF_SECRET is required in production'),
      ),
    ).toBe(true);

    const weakSecret = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const weakIssues = issueMessages({
      ...VALID_PROD_ENV,
      JWT_ACCESS_SECRET: weakSecret,
      CSRF_SECRET: 'B1c2D3e4F5g6H7i8J9k0L1m2N3o4P5q6R7s8T9u0',
    });
    expect(
      weakIssues.some((message) =>
        message.includes('placeholder value or has insufficient entropy'),
      ),
    ).toBe(true);

    const sharedIssues = issueMessages({
      ...VALID_PROD_ENV,
      JWT_ACCESS_SECRET: 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0',
      CSRF_SECRET: 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0',
    });
    expect(sharedIssues).toContain(
      'CSRF_SECRET: CSRF_SECRET must be different from JWT_ACCESS_SECRET.',
    );
  });

  it('requires SSL, certificate verification, and secure cookies in production', () => {
    expect(
      issueMessages({ ...VALID_PROD_ENV, DATABASE_SSL: 'false' }),
    ).toContain('DATABASE_SSL: DATABASE_SSL must be true in production.');
    expect(
      issueMessages({
        ...VALID_PROD_ENV,
        DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
      }),
    ).toContain(
      'DATABASE_SSL_REJECT_UNAUTHORIZED: Database TLS certificate verification must be enabled in production.',
    );
    expect(
      issueMessages({ ...VALID_PROD_ENV, COOKIE_SECURE: 'false' }),
    ).toContain('COOKIE_SECURE: COOKIE_SECURE must be true in production.');
  });

  it('rejects local, default-credential, and malformed database URLs in production', () => {
    for (const url of [
      'postgresql://postgres:postgres@localhost:5432/app',
      'postgresql://postgres:postgres@db.example.com:5432/app',
      'postgresql://app:secret@127.0.0.1:5432/app',
      'not-a-url',
    ]) {
      expect(
        envSchema.safeParse({ ...VALID_PROD_ENV, DATABASE_URL: url }).success,
      ).toBe(false);
    }
  });

  it('parses valid duration units and rejects invalid durations', () => {
    expect(parseDurationToSeconds('45')).toBe(45);
    expect(parseDurationToSeconds('45s')).toBe(45);
    expect(parseDurationToSeconds(' 2M ')).toBe(120);
    expect(parseDurationToSeconds('3h')).toBe(10_800);
    expect(parseDurationToSeconds('7d')).toBe(604_800);

    for (const invalid of ['0', '00m', 'abc', '10x', '-5s', '1.5h']) {
      expect(() => parseDurationToSeconds(invalid)).toThrow(
        /Invalid duration|Duration must be greater than zero/,
      );
    }
  });
});
