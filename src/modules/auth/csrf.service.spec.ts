import { describe, expect, it } from 'vitest';
import { CsrfService } from './csrf.service.js';

describe('CsrfService', () => {
  const service = new CsrfService();

  it('creates a token in random.signature format', () => {
    const token = service.createToken();
    const [random, signature] = token.split('.');
    expect(random.length).toBeGreaterThan(20);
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
});
