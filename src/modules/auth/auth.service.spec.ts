import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import type { DatabaseService } from '../../database/database.service.js';
import type { UserRow } from '../../database/schema/index.js';
import { BusinessException } from '../../common/errors/business.exception.js';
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
  options: { transaction?: ReturnType<typeof vi.fn> } = {},
) {
  const passwords = {
    verifyDummy: vi.fn().mockResolvedValue(undefined),
    verify: vi.fn().mockResolvedValue(false),
    hash: vi.fn().mockResolvedValue('new-hash'),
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
    revokeAllForUser: vi.fn().mockResolvedValue(undefined),
    rotateSession: vi.fn(),
    revokeOtherSessionsAndRotateCurrent: vi.fn(),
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
    getEffectivePermissions: vi.fn().mockResolvedValue(['dashboard.view']),
    invalidate: vi.fn(),
  } as unknown as PermissionService;
  const menus = {
    treeForUser: vi.fn().mockResolvedValue([]),
  } as unknown as MenuService;
  const transaction =
    options.transaction ??
    vi.fn(async (callback: (tx: unknown) => unknown) => callback({}));

  const service = new AuthService(
    { db: { select, update, transaction } } as unknown as DatabaseService,
    passwords,
    tokens,
    sessions,
    csrf,
    audit,
    permissions,
    menus,
  );
  return {
    service,
    passwords,
    sessions,
    tokens,
    csrf,
    audit,
    permissions,
    menus,
    transaction,
  };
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

  it('skips audit when there are no revoked sessions during logout', async () => {
    const { service, sessions, audit } = serviceWith(vi.fn(), vi.fn());
    vi.mocked(sessions.revokeSessionsForLogout).mockResolvedValue({
      userId: null,
      sessionIds: [],
    });
    const res = response();

    await service.logout(undefined, request(), res);

    expect(audit.record).not.toHaveBeenCalled();
    expect(res.clearCookie).toHaveBeenCalled();
  });
});

describe('AuthService refresh', () => {
  it('rejects a missing refresh cookie', async () => {
    const { service, sessions } = serviceWith(vi.fn(), vi.fn());
    const req = request();
    req.cookies = {};

    await expect(service.refresh(req, response())).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
      message: 'Refresh token not found.',
    });
    expect(sessions.rotateSession).not.toHaveBeenCalled();
  });

  it('clears auth cookies on revoked and expired refresh sessions', async () => {
    for (const code of ['TOKEN_REVOKED', 'TOKEN_EXPIRED'] as const) {
      const { service, sessions, csrf } = serviceWith(vi.fn(), vi.fn());
      vi.mocked(sessions.rotateSession).mockRejectedValue(
        BusinessException.unauthenticated('Session revoked.', code),
      );
      const req = request();
      req.cookies = { refresh_token: 'refresh' };
      const res = response();

      await expect(service.refresh(req, res)).rejects.toMatchObject({
        status: 401,
        code,
      });
      expect(res.clearCookie).toHaveBeenCalledTimes(2);
      expect(csrf.clearCookie).toHaveBeenCalledTimes(1);
    }
  });

  it('does not clear cookies for other refresh failures', async () => {
    const { service, sessions } = serviceWith(vi.fn(), vi.fn());
    vi.mocked(sessions.rotateSession).mockRejectedValueOnce(
      BusinessException.unauthenticated('Invalid session.'),
    );
    const req = request();
    req.cookies = { refresh_token: 'refresh' };
    const res = response();
    await expect(service.refresh(req, res)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
    expect(res.clearCookie).not.toHaveBeenCalled();

    vi.mocked(sessions.rotateSession).mockRejectedValueOnce(
      new Error('database down'),
    );
    await expect(service.refresh(req, response())).rejects.toThrow(
      'database down',
    );
  });

  it('rotates cookies, signs the new session, audits, and builds auth context', async () => {
    const session = {
      id: 'session-1',
      userId: 1,
      remember: true,
      familyId: 'family-1',
    };
    const next = {
      sessionId: 'session-2',
      refreshToken: 'refresh-2',
      expiresAt: new Date(),
    };
    const select = vi.fn().mockReturnValueOnce(chain([user()]));
    const { service, sessions, tokens, csrf, audit, permissions, menus } =
      serviceWith(select, vi.fn());
    vi.mocked(sessions.rotateSession).mockResolvedValue({
      session,
      next,
    } as never);
    vi.mocked(tokens.signAccessToken).mockResolvedValue('access-2');
    const req = request();
    req.cookies = { refresh_token: 'refresh-1' };
    const res = response();

    const context = await service.refresh(req, res);

    expect(sessions.rotateSession).toHaveBeenCalledWith('refresh-1', req);
    expect(tokens.signAccessToken).toHaveBeenCalledWith(1, 'session-2');
    expect(csrf.getOrCreate).toHaveBeenCalledWith(req, res);
    expect(csrf.rotate).not.toHaveBeenCalled();
    expect(res.cookie).toHaveBeenCalledWith(
      'access_token',
      'access-2',
      expect.any(Object),
    );
    expect(res.cookie).toHaveBeenCalledWith(
      'refresh_token',
      'refresh-2',
      expect.any(Object),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 1,
        action: 'auth.refresh',
        entityId: 'session-2',
        request: req,
      }),
    );
    expect(context.user.username).toBe('user');
    expect(permissions.getEffective).toHaveBeenCalledWith(1);
    expect(menus.treeForUser).toHaveBeenCalledWith(1, expect.any(Object));
  });
});

describe('AuthService logoutAll and me', () => {
  it('revokes all sessions, invalidates permissions, audits, and clears cookies', async () => {
    const { service, sessions, permissions, audit, csrf } = serviceWith(
      vi.fn(),
      vi.fn(),
    );
    const res = response();

    await service.logoutAll(
      { id: 1, sessionId: 'session-1', username: 'admin', name: 'Admin' },
      request(),
      res,
    );

    expect(sessions.revokeAllForUser).toHaveBeenCalledWith(1);
    expect(permissions.invalidate).toHaveBeenCalledWith(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 1,
        action: 'auth.logout_all',
        entityId: 1,
      }),
    );
    expect(res.clearCookie).toHaveBeenCalledTimes(2);
    expect(csrf.clearCookie).toHaveBeenCalledTimes(1);
  });

  it('clears cookies even when logoutAll revocation fails', async () => {
    const { service, sessions, audit } = serviceWith(vi.fn(), vi.fn());
    vi.mocked(sessions.revokeAllForUser).mockRejectedValue(
      new Error('database down'),
    );
    const res = response();

    await expect(
      service.logoutAll(
        { id: 1, sessionId: 'session-1', username: 'admin', name: 'Admin' },
        request(),
        res,
      ),
    ).rejects.toThrow('database down');
    expect(audit.record).not.toHaveBeenCalled();
    expect(res.clearCookie).toHaveBeenCalledTimes(2);
  });

  it('builds auth context for me and rejects missing users', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([user()]))
      .mockReturnValueOnce(chain([]));
    const { service, permissions, menus } = serviceWith(select, vi.fn());

    const context = await service.me(1);
    expect(context.permissions).toEqual(['dashboard.view']);
    expect(permissions.getEffective).toHaveBeenCalledWith(1);
    expect(menus.treeForUser).toHaveBeenCalledWith(1, expect.any(Object));

    await expect(service.me(99)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });
});

describe('AuthService.updateProfile', () => {
  it('rejects a missing user and an empty update body', async () => {
    const missing = serviceWith(
      vi.fn(() => chain([])),
      vi.fn(),
    );
    await expect(
      missing.service.updateProfile(
        { id: 1, sessionId: 's', username: 'u', name: 'U' },
        { name: 'X' },
        request(),
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });

    const update = vi.fn();
    const empty = serviceWith(
      vi.fn(() => chain([user()])),
      update,
    );
    await expect(
      empty.service.updateProfile(
        { id: 1, sessionId: 's', username: 'u', name: 'U' },
        {},
        request(),
      ),
    ).rejects.toMatchObject({
      status: 422,
      errors: { body: ['At least one field must be provided.'] },
    });
    expect(update).not.toHaveBeenCalled();
  });

  it('returns the current user without writing when nothing changed', async () => {
    const update = vi.fn();
    const { service, audit } = serviceWith(
      vi.fn(() => chain([user()])),
      update,
    );

    const result = await service.updateProfile(
      { id: 1, sessionId: 's', username: 'user', name: 'User' },
      {
        name: 'User',
        username: 'USER',
        email: 'USER@EXAMPLE.COM',
        phone: null,
        address: null,
      },
      request(),
    );

    expect(result.username).toBe('user');
    expect(update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects duplicate username and email with 409', async () => {
    const usernameSelect = vi
      .fn()
      .mockReturnValueOnce(chain([user()]))
      .mockReturnValueOnce(chain([{ id: 2 }]));
    const usernameService = serviceWith(usernameSelect, vi.fn());
    await expect(
      usernameService.service.updateProfile(
        { id: 1, sessionId: 's', username: 'user', name: 'User' },
        { username: 'TakenName' },
        request(),
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      errors: { username: ['Username is already in use.'] },
    });

    const emailSelect = vi
      .fn()
      .mockReturnValueOnce(chain([user()]))
      .mockReturnValueOnce(chain([{ id: 2 }]));
    const emailService = serviceWith(emailSelect, vi.fn());
    await expect(
      emailService.service.updateProfile(
        { id: 1, sessionId: 's', username: 'user', name: 'User' },
        { email: 'Taken@Example.com' },
        request(),
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      errors: { email: ['Email is already in use.'] },
    });
  });

  it('updates profile fields, clears nullables, and audits before/after values', async () => {
    const updated = user({
      name: 'New Name',
      username: 'new_user',
      email: 'new@example.com',
      phone: '12345',
      address: 'New Address',
      updatedAt: new Date('2026-02-01T00:00:00.000Z'),
    });
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([user()]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const updateBuilder = chain([updated]);
    const update = vi.fn(() => updateBuilder);
    const { service, audit } = serviceWith(select, update);
    const req = request();

    const result = await service.updateProfile(
      { id: 1, sessionId: 's', username: 'user', name: 'User' },
      {
        name: 'New Name',
        username: ' NEW_USER ',
        email: ' NEW@EXAMPLE.COM ',
        phone: ' 12345 ',
        address: ' New Address ',
      },
      req,
    );

    expect(updateBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'New Name',
        username: 'new_user',
        email: 'new@example.com',
        phone: '12345',
        address: 'New Address',
        updatedBy: 1,
      }),
    );
    expect(result.username).toBe('new_user');
    expect(audit.record).toHaveBeenCalledWith({
      actorUserId: 1,
      action: 'user.profile.update',
      entityType: 'user',
      entityId: 1,
      before: {
        name: 'User',
        username: 'user',
        email: 'user@example.com',
        phone: null,
        address: null,
      },
      after: {
        name: 'New Name',
        username: 'new_user',
        email: 'new@example.com',
        phone: '12345',
        address: 'New Address',
      },
      request: req,
    });
  });

  it('clears nullable email, phone, and address values', async () => {
    const current = user({
      email: 'old@example.com',
      phone: '12345',
      address: 'Old Address',
    });
    const updated = user({ email: null, phone: null, address: null });
    const updateBuilder = chain([updated]);
    const { service } = serviceWith(
      vi.fn(() => chain([current])),
      vi.fn(() => updateBuilder),
    );

    const result = await service.updateProfile(
      { id: 1, sessionId: 's', username: 'user', name: 'User' },
      { email: null, phone: '  ', address: '' },
      request(),
    );

    expect(updateBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        email: null,
        phone: null,
        address: null,
      }),
    );
    expect(result.email).toBeNull();
  });

  it('maps unique violations, missing update rows, and rethrows other errors', async () => {
    for (const [constraint, field, message] of [
      ['ux_users_email', 'email', 'Email is already in use.'],
      ['ux_users_username', 'username', 'Username is already in use.'],
      [undefined, 'username', 'Username is already in use.'],
    ] as const) {
      const update = vi.fn(() => {
        throw { code: '23505', constraint };
      });
      const { service } = serviceWith(
        vi.fn(() => chain([user()])),
        update,
      );
      await expect(
        service.updateProfile(
          { id: 1, sessionId: 's', username: 'user', name: 'User' },
          { name: 'Changed' },
          request(),
        ),
      ).rejects.toMatchObject({
        status: 409,
        code: 'CONFLICT',
        errors: { [field]: [message] },
      });
    }

    const missingRow = serviceWith(
      vi.fn(() => chain([user()])),
      vi.fn(() => chain([])),
    );
    await expect(
      missingRow.service.updateProfile(
        { id: 1, sessionId: 's', username: 'user', name: 'User' },
        { name: 'Changed' },
        request(),
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });

    const otherError = serviceWith(
      vi.fn(() => chain([user()])),
      vi.fn(() => {
        throw new Error('database offline');
      }),
    );
    await expect(
      otherError.service.updateProfile(
        { id: 1, sessionId: 's', username: 'user', name: 'User' },
        { name: 'Changed' },
        request(),
      ),
    ).rejects.toThrow('database offline');
  });
});

describe('AuthService.changePassword', () => {
  const actor = {
    id: 1,
    sessionId: 'session-1',
    username: 'user',
    name: 'User',
  };

  it('rejects mismatched confirmation before loading the user', async () => {
    const select = vi.fn();
    const { service } = serviceWith(select, vi.fn());

    await expect(
      service.changePassword(
        actor,
        {
          current_password: 'old-password',
          password: 'new-password-123',
          password_confirmation: 'different-password',
        },
        request(),
        response(),
      ),
    ).rejects.toMatchObject({
      status: 422,
      errors: {
        password_confirmation: ['Password confirmation does not match.'],
      },
    });
    expect(select).not.toHaveBeenCalled();
  });

  it('rejects missing users and incorrect current passwords', async () => {
    const missing = serviceWith(
      vi.fn(() => chain([])),
      vi.fn(),
    );
    await expect(
      missing.service.changePassword(
        actor,
        {
          current_password: 'old-password',
          password: 'new-password-123',
          password_confirmation: 'new-password-123',
        },
        request(),
        response(),
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });

    const wrong = serviceWith(
      vi.fn(() => chain([user()])),
      vi.fn(),
    );
    vi.mocked(wrong.passwords.verify).mockResolvedValue(false);
    await expect(
      wrong.service.changePassword(
        actor,
        {
          current_password: 'wrong-password',
          password: 'new-password-123',
          password_confirmation: 'new-password-123',
        },
        request(),
        response(),
      ),
    ).rejects.toMatchObject({
      status: 422,
      errors: { current_password: ['Current password is incorrect.'] },
    });
    expect(wrong.passwords.hash).not.toHaveBeenCalled();
  });

  it('updates the password, rotates the current session, clears other sessions, and audits', async () => {
    const req = request();
    const res = response();
    const txUpdate = chain([{ id: 1 }]);
    const tx = { update: vi.fn(() => txUpdate) };
    const transaction = vi.fn(
      async (callback: (executor: unknown) => unknown) => callback(tx),
    );
    const { service, passwords, sessions, tokens, csrf, audit } = serviceWith(
      vi.fn(() => chain([user()])),
      vi.fn(),
      { transaction },
    );
    vi.mocked(passwords.verify).mockResolvedValue(true);
    vi.mocked(passwords.hash).mockResolvedValue('new-hash');
    vi.mocked(sessions.revokeOtherSessionsAndRotateCurrent).mockResolvedValue({
      sessionId: 'session-2',
      refreshToken: 'refresh-2',
      expiresAt: new Date(),
      remember: true,
    });
    vi.mocked(tokens.signAccessToken).mockResolvedValue('access-2');

    await service.changePassword(
      actor,
      {
        current_password: 'old-password',
        password: 'new-password-123',
        password_confirmation: 'new-password-123',
      },
      req,
      res,
    );

    expect(passwords.hash).toHaveBeenCalledWith('new-password-123');
    expect(txUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({
        passwordHash: 'new-hash',
        passwordChangedAt: expect.any(Date),
        updatedBy: 1,
      }),
    );
    expect(sessions.revokeOtherSessionsAndRotateCurrent).toHaveBeenCalledWith(
      tx,
      1,
      'session-1',
      req,
    );
    expect(tokens.signAccessToken).toHaveBeenCalledWith(1, 'session-2');
    expect(csrf.rotate).toHaveBeenCalledWith(res);
    expect(res.cookie).toHaveBeenCalledWith(
      'access_token',
      'access-2',
      expect.any(Object),
    );
    expect(res.cookie).toHaveBeenCalledWith(
      'refresh_token',
      'refresh-2',
      expect.any(Object),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 1,
        action: 'user.password.change',
        entityId: 1,
        request: req,
      }),
    );
  });

  it('rejects when the password update returns no active user row', async () => {
    const tx = { update: vi.fn(() => chain([])) };
    const { service, sessions, passwords } = serviceWith(
      vi.fn(() => chain([user()])),
      vi.fn(),
      {
        transaction: vi.fn(async (callback: (executor: unknown) => unknown) =>
          callback(tx),
        ),
      },
    );
    vi.mocked(passwords.verify).mockResolvedValue(true);
    await expect(
      service.changePassword(
        actor,
        {
          current_password: 'old-password',
          password: 'new-password-123',
          password_confirmation: 'new-password-123',
        },
        request(),
        response(),
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(sessions.revokeOtherSessionsAndRotateCurrent).not.toHaveBeenCalled();
  });
});
