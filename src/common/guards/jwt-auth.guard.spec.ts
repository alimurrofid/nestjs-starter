import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { OPTIONAL_AUTH_KEY } from '../decorators/optional-auth.decorator.js';
import { BusinessException } from '../errors/business.exception.js';
import type { DatabaseService } from '../../database/database.service.js';
import type { SessionService } from '../../modules/auth/session.service.js';
import type { TokenService } from '../../modules/auth/token.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of ['from', 'innerJoin', 'where', 'limit']) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

interface RequestShape {
  cookies?: Record<string, string | undefined>;
  user?: unknown;
}

function contextFor(request: RequestShape): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

const future = new Date(Date.now() + 60_000);

function sessionRow(overrides: Record<string, unknown> = {}) {
  return {
    sessionId: 'session-1',
    revokedAt: null,
    replacedBySessionId: null,
    expiresAt: future,
    userId: 7,
    userName: 'User',
    username: 'user',
    userIsActive: true,
    ...overrides,
  };
}

function makeGuard(options: {
  isPublic?: boolean;
  optionalAuth?: boolean;
  rows?: unknown[];
}) {
  const reflector = {
    getAllAndOverride: vi.fn((key: string) => {
      if (key === IS_PUBLIC_KEY) return options.isPublic;
      if (key === OPTIONAL_AUTH_KEY) return options.optionalAuth;
      return undefined;
    }),
  } as unknown as Reflector;
  const tokens = {
    verifyAccessToken: vi.fn().mockResolvedValue({
      sub: '7',
      sid: 'session-1',
      typ: 'access',
      ver: 1,
    }),
  };
  const sessions = { revokeSession: vi.fn().mockResolvedValue(undefined) };
  const select = vi.fn(() => chain(options.rows ?? []));
  const database = { db: { select } } as unknown as DatabaseService;
  const guard = new JwtAuthGuard(
    reflector,
    tokens as unknown as TokenService,
    sessions as unknown as SessionService,
    database,
  );
  return { guard, tokens, sessions, select };
}

describe('JwtAuthGuard', () => {
  it('allows public routes without a token', async () => {
    const { guard, tokens } = makeGuard({ isPublic: true });
    const request: RequestShape = { cookies: {} };
    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(tokens.verifyAccessToken).not.toHaveBeenCalled();
  });

  it('allows optional auth without a token', async () => {
    const { guard } = makeGuard({ optionalAuth: true });
    const request: RequestShape = { cookies: {} };
    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
  });

  it('rejects missing token on protected routes with 401', async () => {
    const { guard } = makeGuard({});
    await expect(
      guard.canActivate(contextFor({ cookies: {} })),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('rejects invalid tokens from TokenService', async () => {
    const { guard, tokens } = makeGuard({});
    tokens.verifyAccessToken.mockRejectedValueOnce(
      BusinessException.unauthenticated(
        'Access token has expired.',
        'TOKEN_EXPIRED',
      ),
    );
    await expect(
      guard.canActivate(contextFor({ cookies: { access_token: 'token' } })),
    ).rejects.toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
  });

  it('rethrows non-Business errors on optional auth routes', async () => {
    const { guard, tokens } = makeGuard({ optionalAuth: true });
    tokens.verifyAccessToken.mockRejectedValueOnce(new Error('boom'));
    await expect(
      guard.canActivate(contextFor({ cookies: { access_token: 'token' } })),
    ).rejects.toThrow('boom');
  });

  it('allows optional auth with an invalid token', async () => {
    const { guard, tokens } = makeGuard({ optionalAuth: true });
    tokens.verifyAccessToken.mockRejectedValueOnce(
      BusinessException.unauthenticated('Invalid session.'),
    );
    const request: RequestShape = { cookies: { access_token: 'token' } };
    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('rejects a missing session row or mismatched user id', async () => {
    const { guard: missingGuard } = makeGuard({ rows: [] });
    await expect(
      missingGuard.canActivate(
        contextFor({ cookies: { access_token: 'token' } }),
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });

    const { guard: mismatchGuard } = makeGuard({
      rows: [sessionRow({ userId: 99 })],
    });
    await expect(
      mismatchGuard.canActivate(
        contextFor({ cookies: { access_token: 'token' } }),
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('rejects revoked or replaced sessions with TOKEN_REVOKED', async () => {
    for (const overrides of [
      { revokedAt: new Date() },
      {
        replacedBySessionId: '22222222-2222-4222-8222-222222222222',
      },
    ]) {
      const { guard } = makeGuard({ rows: [sessionRow(overrides)] });
      await expect(
        guard.canActivate(contextFor({ cookies: { access_token: 'token' } })),
      ).rejects.toMatchObject({ status: 401, code: 'TOKEN_REVOKED' });
    }
  });

  it('rejects expired sessions with TOKEN_EXPIRED', async () => {
    const { guard } = makeGuard({
      rows: [sessionRow({ expiresAt: new Date(Date.now() - 1000) })],
    });
    await expect(
      guard.canActivate(contextFor({ cookies: { access_token: 'token' } })),
    ).rejects.toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
  });

  it('revokes the session and rejects inactive users with TOKEN_REVOKED', async () => {
    const { guard, sessions } = makeGuard({
      rows: [sessionRow({ userIsActive: false })],
    });
    await expect(
      guard.canActivate(contextFor({ cookies: { access_token: 'token' } })),
    ).rejects.toMatchObject({ status: 401, code: 'TOKEN_REVOKED' });
    expect(sessions.revokeSession).toHaveBeenCalledWith('session-1');
  });

  it('attaches the authenticated user context on success', async () => {
    const { guard } = makeGuard({ rows: [sessionRow()] });
    const request = {
      cookies: { access_token: 'token' },
    } as unknown as Request & { user?: unknown };

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.user).toEqual({
      id: 7,
      sessionId: 'session-1',
      username: 'user',
      name: 'User',
    });
  });
});
