import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { BusinessException } from '../errors/business.exception.js';
import { CsrfGuard } from './csrf.guard.js';
import type { CsrfService } from '../../modules/auth/csrf.service.js';

interface RequestShape {
  method: string;
  headers: Record<string, string | undefined>;
  cookies?: Record<string, string | undefined>;
}

function contextFor(request: RequestShape): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

function guardWith(verifyResult: boolean): {
  guard: CsrfGuard;
  verifyToken: ReturnType<typeof vi.fn>;
} {
  const verifyToken = vi.fn(() => verifyResult);
  const csrf = { verifyToken } as unknown as CsrfService;
  return { guard: new CsrfGuard(csrf), verifyToken };
}

function expectInvalid(fn: () => unknown): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(BusinessException);
    expect((error as BusinessException).code).toBe('CSRF_INVALID');
    expect((error as BusinessException).status).toBe(403);
    return;
  }
  throw new Error('Expected CSRF_INVALID.');
}

describe('CsrfGuard', () => {
  it('allows safe methods without CSRF headers', () => {
    const { guard, verifyToken } = guardWith(true);
    const request: RequestShape = { method: 'GET', headers: {} };
    expect(guard.canActivate(contextFor(request))).toBe(true);
    expect(verifyToken).not.toHaveBeenCalled();
  });

  it('rejects mutations without X-Requested-With', () => {
    const { guard } = guardWith(true);
    expectInvalid(() =>
      guard.canActivate(
        contextFor({
          method: 'POST',
          headers: { 'x-csrf-token': 'token' },
          cookies: { csrf_token: 'token' },
        }),
      ),
    );
  });

  it('rejects mutations when header and cookie differ', () => {
    const { guard } = guardWith(true);
    expectInvalid(() =>
      guard.canActivate(
        contextFor({
          method: 'POST',
          headers: {
            'x-requested-with': 'XMLHttpRequest',
            'x-csrf-token': 'one',
          },
          cookies: { csrf_token: 'two' },
        }),
      ),
    );
  });

  it('rejects mutations when the token signature is invalid', () => {
    const { guard } = guardWith(false);
    expectInvalid(() =>
      guard.canActivate(
        contextFor({
          method: 'PATCH',
          headers: {
            'x-requested-with': 'XMLHttpRequest',
            'x-csrf-token': 'token',
          },
          cookies: { csrf_token: 'token' },
        }),
      ),
    );
  });

  it('allows mutations when both checks pass', () => {
    const { guard, verifyToken } = guardWith(true);
    const request: RequestShape = {
      method: 'DELETE',
      headers: {
        'x-requested-with': 'XMLHttpRequest',
        'x-csrf-token': 'token',
      },
      cookies: { csrf_token: 'token' },
    };
    expect(guard.canActivate(contextFor(request))).toBe(true);
    expect(verifyToken).toHaveBeenCalledWith('token');
  });

  it('rejects mutations with missing token headers or cookies without verifying', () => {
    const cases: RequestShape[] = [
      {
        method: 'POST',
        headers: { 'x-requested-with': 'XMLHttpRequest' },
        cookies: { csrf_token: 'token' },
      },
      {
        method: 'PUT',
        headers: {
          'x-requested-with': 'XMLHttpRequest',
          'x-csrf-token': 'token',
        },
      },
      {
        method: 'PATCH',
        headers: {
          'x-requested-with': 'XMLHttpRequest',
          'x-csrf-token': '',
        },
        cookies: {},
      },
    ];
    for (const request of cases) {
      const { guard, verifyToken } = guardWith(true);
      expectInvalid(() => guard.canActivate(contextFor(request)));
      expect(verifyToken).not.toHaveBeenCalled();
    }
  });

  it('rejects case-sensitive X-Requested-With values and tokens of different lengths', () => {
    const { guard: wrongCase } = guardWith(true);
    expectInvalid(() =>
      wrongCase.canActivate(
        contextFor({
          method: 'POST',
          headers: {
            'x-requested-with': 'xmlhttprequest',
            'x-csrf-token': 'token',
          },
          cookies: { csrf_token: 'token' },
        }),
      ),
    );

    const { guard: lengthMismatch, verifyToken } = guardWith(true);
    expectInvalid(() =>
      lengthMismatch.canActivate(
        contextFor({
          method: 'POST',
          headers: {
            'x-requested-with': 'XMLHttpRequest',
            'x-csrf-token': 'short',
          },
          cookies: { csrf_token: 'much-longer-token' },
        }),
      ),
    );
    expect(verifyToken).not.toHaveBeenCalled();
  });

  it('allows HEAD and OPTIONS safe methods', () => {
    const { guard } = guardWith(false);
    for (const method of ['HEAD', 'OPTIONS', 'GET']) {
      expect(guard.canActivate(contextFor({ method, headers: {} }))).toBe(true);
    }
  });
});
