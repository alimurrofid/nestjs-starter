import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { CsrfService } from './csrf.service.js';

function requestWith(cookies: Record<string, string> = {}): Request {
  return { cookies } as unknown as Request;
}

function response(): Response {
  return { cookie: vi.fn(), clearCookie: vi.fn() } as unknown as Response;
}

describe('CsrfService', () => {
  const service = new CsrfService();

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a token in random.expiresAt.signature format', () => {
    const token = service.createToken();
    const [random, expiresAt, signature] = token.split('.');
    expect(random.length).toBeGreaterThan(20);
    expect(Number(expiresAt)).toBeGreaterThan(Date.now());
    expect(signature.length).toBeGreaterThan(20);
  });

  it('verifies a token it created', () => {
    const token = service.createToken();
    expect(service.verifyToken(token)).toBe(true);
  });

  it('rejects tampered, malformed, and empty tokens', () => {
    const token = service.createToken();
    expect(service.verifyToken(`${token}x`)).toBe(false);
    expect(service.verifyToken('nodot')).toBe(false);
    expect(service.verifyToken('')).toBe(false);
    expect(service.verifyToken(undefined)).toBe(false);
  });

  it('rejects a token whose expiry was changed without re-signing', () => {
    const token = service.createToken();
    const [random, expiresAt, signature] = token.split('.');
    const forged = `${random}.${Number(expiresAt) + 60_000}.${signature}`;
    expect(service.verifyToken(forged)).toBe(false);
  });

  it('rejects an expired token', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const token = service.createToken();

    vi.setSystemTime(new Date('2026-01-09T00:00:00.000Z'));
    expect(service.verifyToken(token)).toBe(false);
  });

  it('reuses a valid cookie token and sets the cookie', () => {
    const token = service.createToken();
    const responseMock = response();
    const result = service.getOrCreate(
      requestWith({ csrf_token: token }),
      responseMock,
    );

    expect(result.token).toBe(token);
    expect(result.expires_at).toBe(new Date(Number(token.split('.')[1])).toISOString());
    expect(responseMock.cookie).toHaveBeenCalled();
  });

  it('creates a new token when the cookie is missing or invalid', () => {
    const responseMock = response();
    const result = service.getOrCreate(requestWith({ csrf_token: 'invalid' }), responseMock);

    expect(result.token).not.toBe('invalid');
    expect(service.verifyToken(result.token)).toBe(true);
    expect(responseMock.cookie).toHaveBeenCalled();
  });

  it('clears the cookie with the shared options', () => {
    const responseMock = response();
    service.clearCookie(responseMock);
    expect(responseMock.clearCookie).toHaveBeenCalled();
  });
});
