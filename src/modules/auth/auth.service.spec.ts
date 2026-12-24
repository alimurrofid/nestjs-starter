import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import type { DatabaseService } from '../../database/database.service.js';
import type { UserRow } from '../../database/schema/index.js';
import { AuthService } from './auth.service.js';
import type { CsrfService } from './csrf.service.js';
import type { PasswordService } from './password.service.js';
import type { SessionService } from './session.service.js';
import type { TokenService } from './token.service.js';
import type { AuditService } from '../audit/audit.service.js';
import type { PermissionService } from '../rbac/permission.service.js';
import type { MenuService } from '../rbac/menu.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of ['from', 'where', 'limit', 'set', 'returning']) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

function user(overrides: Partial<UserRow> = {}): UserRow {
  return {
    id: 1,
    name: 'User',
    username: 'user',
    email: 'user@example.com',
    phone: null,
    address: null,
    passwordHash: 'hash',
    isActive: true,
    lastLoginAt: null,
    passwordChangedAt: null,
    failedLoginAttempts: 0,
    lockedUntil: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    createdBy: null,
    updatedBy: null,
    ...overrides,
  };
}

function serviceWith(
  select: ReturnType<typeof vi.fn>,
  update: ReturnType<typeof vi.fn>,
) {
  const passwords = {
    verifyDummy: vi.fn().mockResolvedValue(undefined),
    verify: vi.fn(),
  } as unknown as PasswordService;
  const sessions = {
    createSession: vi.fn().mockResolvedValue({
      sessionId: 'session-1',
      refreshToken: 'refresh-1',
      expiresAt: new Date(),
    }),
    revokeSessionsForLogout: vi.fn().mockResolvedValue({
      userId: 1,
      sessionIds: [],
    }),
  } as unknown as SessionService;
  const tokens = {
    signAccessToken: vi.fn().mockResolvedValue('access-1'),
  } as unknown as TokenService;
  const csrf = {
    getOrCreate: vi.fn().mockReturnValue({ token: 'csrf', expires_at: '' }),
    rotate: vi.fn().mockReturnValue({ token: 'csrf-rotated', expires_at: '' }),
    clearCookie: vi.fn(),
  } as unknown as CsrfService;
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuditService;
  const permissions = {
    getEffective: vi.fn().mockResolvedValue({
      permissions: ['dashboard.view'],
      permissionIds: [1],
      isSuperAdmin: false,
    }),
  } as unknown as PermissionService;
  const menus = {
    treeForUser: vi.fn().mockResolvedValue([]),
  } as unknown as MenuService;

  const service = new AuthService(
    { db: { select, update } } as unknown as DatabaseService,
    passwords,
    tokens,
    sessions,
    csrf,
    audit,
    permissions,
    menus,
  );
  return { service, passwords, sessions, tokens, audit };
}

function request(): Request {
  return {
    ip: '127.0.0.1',
    cookies: {},
    get: vi.fn(),
  } as unknown as Request;
}

function response(): Response {
  return { cookie: vi.fn(), clearCookie: vi.fn() } as unknown as Response;
}

describe('AuthService login', () => {
  it('returns generic 401 and runs dummy password verify when the account is locked', async () => {
    const select = vi.fn(() =>
      chain([user({ lockedUntil: new Date(Date.now() + 60_000) })]),
    );
    const update = vi.fn(() => chain([]));
    const { service, passwords } = serviceWith(select, update);

    await expect(
      service.login(
        { username: 'user', password: 'secret', remember: false },
        request(),
        response(),
      ),
    ).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
      message: 'Invalid username or password.',
    });
    expect(passwords.verifyDummy).toHaveBeenCalledWith('secret');
    expect(passwords.verify).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('does not log raw unknown username in audit entityId', async () => {
    const select = vi.fn(() => chain([]));
    const update = vi.fn(() => chain([]));
    const { service, passwords, audit } = serviceWith(select, update);

    await expect(
      service.login(
        { username: 'maybe-my-password', password: 'x', remember: false },
        request(),
        response(),
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });

    expect(passwords.verifyDummy).toHaveBeenCalledWith('x');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.login.failed',
        entityId: expect.stringMatching(/^unknown:[0-9a-f]{16}$/),
      }),
    );
  });

  it('returns generic 401 and preserves active lockout in the atomic update SQL', async () => {
    const select = vi.fn(() => chain([user()]));
    let capturedSet: Record<string, unknown> | undefined;
    const update = vi.fn(() => {
      const builder = chain([]);
      builder.set = vi.fn((payload: Record<string, unknown>) => {
        capturedSet = payload;
        return builder;
      });
      return builder;
    });
    const { service, passwords } = serviceWith(select, update);
    passwords.verify = vi.fn().mockResolvedValue(false);

    await expect(
      service.login(
        { username: 'user', password: 'wrong', remember: false },
        request(),
        response(),
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(update).toHaveBeenCalled();
    const dialect = new PgDialect();
    const lockedUntilSql = dialect.sqlToQuery(
      capturedSet?.lockedUntil as Parameters<typeof dialect.sqlToQuery>[0],
    ).sql;
    const attemptsSql = dialect.sqlToQuery(
      capturedSet?.failedLoginAttempts as Parameters<
        typeof dialect.sqlToQuery
      >[0],
    ).sql;
    expect(lockedUntilSql).toContain('"locked_until" > now()');
    expect(attemptsSql).toContain('"locked_until" > now()');
  });

  it('returns 403 for an inactive user', async () => {
    const select = vi.fn(() => chain([user({ isActive: false })]));
    const update = vi.fn(() => chain([]));
    const { service, passwords } = serviceWith(select, update);
    passwords.verify = vi.fn().mockResolvedValue(true);

    await expect(
      service.login(
        { username: 'user', password: 'secret', remember: false },
        request(),
        response(),
      ),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(update).not.toHaveBeenCalled();
  });

  it('creates a session and returns auth context on success', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([user()]))
      .mockReturnValueOnce(chain([user()]));
    const update = vi.fn(() => chain([]));
    const { service, passwords, sessions, tokens } = serviceWith(
      select,
      update,
    );
    passwords.verify = vi.fn().mockResolvedValue(true);

    const result = await service.login(
      { username: 'user', password: 'secret', remember: false },
      request(),
      response(),
    );

    expect(result.user.username).toBe('user');
    expect(sessions.createSession).toHaveBeenCalled();
    expect(tokens.signAccessToken).toHaveBeenCalledWith(1, 'session-1');
  });
});

describe('AuthService logout', () => {
  it('revokes the whole token family for access and refresh cookies', async () => {
    const select = vi.fn();
    const update = vi.fn();
    const { service, sessions, audit } = serviceWith(select, update);
    vi.mocked(sessions.revokeSessionsForLogout).mockResolvedValue({
      userId: 1,
      sessionIds: ['session-1', 'session-2'],
    });
    const req = request();
    req.cookies = { refresh_token: 'refresh-1' };
    const res = response();

    await service.logout(
      { id: 1, sessionId: 'session-1', username: 'admin', name: 'Admin' },
      req,
      res,
    );

    expect(sessions.revokeSessionsForLogout).toHaveBeenCalledWith({
      sessionId: 'session-1',
      refreshToken: 'refresh-1',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.logout',
        entityId: 'session-1',
        after: { session_ids: ['session-1', 'session-2'] },
      }),
    );
    expect(res.clearCookie).toHaveBeenCalled();
  });

  it('clears cookies even when family revocation fails', async () => {
    const { service, sessions } = serviceWith(vi.fn(), vi.fn());
    vi.mocked(sessions.revokeSessionsForLogout).mockRejectedValue(
      new Error('database unavailable'),
    );
    const res = response();

    await expect(
      service.logout(
        { id: 1, sessionId: 'session-1', username: 'admin', name: 'Admin' },
        request(),
        res,
      ),
    ).rejects.toThrow('database unavailable');
    expect(res.clearCookie).toHaveBeenCalled();
  });
});
