import { describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { DatabaseService } from '../../database/database.service.js';
import type { UserSessionRow } from '../../database/schema/index.js';
import type { AuditService } from '../audit/audit.service.js';
import { SessionService } from './session.service.js';
import type { TokenService } from './token.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of [
    'from',
    'where',
    'limit',
    'set',
    'values',
    'returning',
    'for',
    'innerJoin',
    'orderBy',
    'delete',
  ]) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

function sessionRow(overrides: Partial<UserSessionRow> = {}): UserSessionRow {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    userId: 7,
    familyId: '22222222-2222-4222-8222-222222222222',
    refreshTokenHash: 'hash-old',
    remember: false,
    userAgent: 'agent',
    ipAddress: '127.0.0.1',
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    replacedBySessionId: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    lastUsedAt: null,
    ...overrides,
  };
}

const request = {
  ip: '127.0.0.1',
  get: vi.fn((name: string) =>
    name === 'user-agent' ? 'jest-agent' : undefined,
  ),
} as unknown as Parameters<SessionService['createSession']>[2];

function makeService(options: {
  db?: Record<string, unknown>;
  audit?: { record: ReturnType<typeof vi.fn> };
  tokens?: {
    generateRefreshToken?: ReturnType<typeof vi.fn>;
    hashRefreshToken?: ReturnType<typeof vi.fn>;
  };
}) {
  const tokens = {
    generateRefreshToken:
      options.tokens?.generateRefreshToken ??
      vi
        .fn()
        .mockReturnValueOnce('refresh-new')
        .mockReturnValue('refresh-other'),
    hashRefreshToken:
      options.tokens?.hashRefreshToken ??
      vi.fn((token: string) => `hashed:${token}`),
  };
  const audit = options.audit ?? {
    record: vi.fn().mockResolvedValue(undefined),
  };
  const service = new SessionService(
    { db: options.db ?? {} } as unknown as DatabaseService,
    tokens as unknown as TokenService,
    audit as unknown as AuditService,
  );
  return { service, tokens, audit };
}

function transactionalDb(tx: Record<string, unknown>) {
  return {
    transaction: vi.fn(async (callback: (executor: unknown) => unknown) =>
      callback(tx),
    ),
  };
}

describe('SessionService reads and creation', () => {
  it('creates a session with a fresh refresh token, family id, request metadata, and TTL', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const insertBuilder = chain([
      { id: '33333333-3333-4333-8333-333333333333' },
    ]);
    const { service, tokens } = makeService({
      db: { insert: vi.fn(() => insertBuilder) },
    });

    const created = await service.createSession(7, false, request);

    expect(tokens.hashRefreshToken).toHaveBeenCalledWith('refresh-new');
    expect(insertBuilder.values).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 7,
        familyId: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
        ),
        refreshTokenHash: 'hashed:refresh-new',
        remember: false,
        userAgent: 'jest-agent',
        ipAddress: '127.0.0.1',
        expiresAt: expect.any(Date),
      }),
    );
    expect(created).toEqual({
      sessionId: '33333333-3333-4333-8333-333333333333',
      refreshToken: 'refresh-new',
      expiresAt: expect.any(Date),
    });
    expect(created.expiresAt.getTime()).toBeGreaterThan(Date.now());
    vi.useRealTimers();
  });

  it('uses the supplied family id and remember TTL', async () => {
    const insertBuilder = chain([
      { id: '33333333-3333-4333-8333-333333333333' },
    ]);
    const { service } = makeService({
      db: { insert: vi.fn(() => insertBuilder) },
    });
    const fixedFamily = '44444444-4444-4444-8444-444444444444';

    const created = await service.createSession(
      7,
      true,
      undefined,
      fixedFamily,
    );

    expect(insertBuilder.values).toHaveBeenCalledWith(
      expect.objectContaining({
        familyId: fixedFamily,
        remember: true,
        userAgent: null,
        ipAddress: null,
      }),
    );
    expect(created.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('finds sessions and family ids by refresh token hash and id', async () => {
    const row = sessionRow();
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([row]))
      .mockReturnValueOnce(chain([{ familyId: row.familyId }]))
      .mockReturnValueOnce(chain([row]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const { service } = makeService({ db: { select } });

    await expect(service.findByRefreshToken('refresh')).resolves.toEqual(row);
    await expect(service.findFamilyIdByRefreshToken('refresh')).resolves.toBe(
      row.familyId,
    );
    await expect(service.findById(row.id)).resolves.toEqual(row);
    await expect(
      service.findByRefreshToken('missing'),
    ).resolves.toBeUndefined();
    await expect(
      service.findFamilyIdByRefreshToken('missing'),
    ).resolves.toBeUndefined();
  });
});

describe('SessionService.rotateSession', () => {
  it('rejects a missing refresh token as unauthenticated', async () => {
    const tx = {
      select: vi.fn(() => chain([])),
      update: vi.fn(),
      insert: vi.fn(),
    };
    const { service, audit } = makeService({ db: transactionalDb(tx) });

    await expect(service.rotateSession('missing')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
      message: 'Invalid session. Please sign in again.',
    });
    expect(tx.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('detects reuse of a revoked or replaced session, revokes the family, and audits', async () => {
    for (const overrides of [
      { revokedAt: new Date('2026-01-01T00:00:00.000Z') },
      {
        replacedBySessionId: '55555555-5555-4555-8555-555555555555',
      },
    ]) {
      const updateBuilder = chain([]);
      const tx = {
        select: vi.fn(() => chain([sessionRow(overrides)])),
        update: vi.fn(() => updateBuilder),
        insert: vi.fn(),
      };
      const { service, audit } = makeService({ db: transactionalDb(tx) });

      await expect(
        service.rotateSession('old-refresh', request),
      ).rejects.toMatchObject({ status: 401, code: 'TOKEN_REVOKED' });
      expect(updateBuilder.set).toHaveBeenCalledWith(
        expect.objectContaining({ revokedAt: expect.any(Date) }),
      );
      expect(tx.insert).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: 7,
          action: 'auth.refresh.reuse',
          entityType: 'user_session',
          entityId: '11111111-1111-4111-8111-111111111111',
          request,
        }),
      );
    }
  });

  it('rejects an expired session without mutating or auditing', async () => {
    const tx = {
      select: vi.fn(() =>
        chain([sessionRow({ expiresAt: new Date(Date.now() - 1000) })]),
      ),
      update: vi.fn(),
      insert: vi.fn(),
    };
    const { service, audit } = makeService({ db: transactionalDb(tx) });

    await expect(service.rotateSession('refresh')).rejects.toMatchObject({
      status: 401,
      code: 'TOKEN_EXPIRED',
    });
    expect(tx.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects inactive or missing users and revokes the family', async () => {
    for (const users of [[{ isActive: false }], []]) {
      const updateBuilder = chain([]);
      const tx = {
        select: vi
          .fn()
          .mockReturnValueOnce(chain([sessionRow()]))
          .mockReturnValueOnce(chain(users)),
        update: vi.fn(() => updateBuilder),
        insert: vi.fn(),
      };
      const { service } = makeService({ db: transactionalDb(tx) });

      await expect(service.rotateSession('refresh')).rejects.toMatchObject({
        status: 401,
        code: 'TOKEN_REVOKED',
      });
      expect(updateBuilder.set).toHaveBeenCalledWith(
        expect.objectContaining({ revokedAt: expect.any(Date) }),
      );
      expect(tx.insert).not.toHaveBeenCalled();
    }
  });

  it('rotates a valid session, inserts the next family member, and returns updated rows', async () => {
    const old = sessionRow({ remember: true });
    const updated = sessionRow({
      revokedAt: new Date(),
      replacedBySessionId: '66666666-6666-4666-8666-666666666666',
      lastUsedAt: new Date(),
      remember: true,
    });
    const insertBuilder = chain([
      { id: '66666666-6666-4666-8666-666666666666' },
    ]);
    const updateBuilder = chain([updated]);
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce(chain([old]))
        .mockReturnValueOnce(chain([{ isActive: true }])),
      insert: vi.fn(() => insertBuilder),
      update: vi.fn(() => updateBuilder),
    };
    const { service, tokens } = makeService({ db: transactionalDb(tx) });

    const rotated = await service.rotateSession('refresh-old', request);

    expect(tokens.hashRefreshToken).toHaveBeenCalledWith('refresh-old');
    expect(insertBuilder.values).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 7,
        familyId: old.familyId,
        remember: true,
        userAgent: 'jest-agent',
      }),
    );
    expect(updateBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        revokedAt: expect.any(Date),
        replacedBySessionId: '66666666-6666-4666-8666-666666666666',
        lastUsedAt: expect.any(Date),
      }),
    );
    expect(rotated.session).toEqual(updated);
    expect(rotated.next.sessionId).toBe('66666666-6666-4666-8666-666666666666');
  });
});

describe('SessionService.revokeOtherSessionsAndRotateCurrent', () => {
  it('revokes other sessions, inserts a replacement, and revokes the current row', async () => {
    const current = sessionRow({ remember: true });
    const selectBuilder = chain([current]);
    const otherUpdate = chain([]);
    const currentUpdate = chain([]);
    const insertBuilder = chain([
      { id: '77777777-7777-4777-8777-777777777777' },
    ]);
    const executor = {
      select: vi.fn(() => selectBuilder),
      update: vi
        .fn()
        .mockReturnValueOnce(otherUpdate)
        .mockReturnValueOnce(currentUpdate),
      insert: vi.fn(() => insertBuilder),
    };
    const { service, tokens } = makeService({});

    const rotated = await service.revokeOtherSessionsAndRotateCurrent(
      executor as never,
      7,
      current.id,
      request,
    );

    expect(tokens.hashRefreshToken).toHaveBeenCalled();
    expect(otherUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({ revokedAt: expect.any(Date) }),
    );
    expect(insertBuilder.values).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 7,
        familyId: current.familyId,
        remember: true,
      }),
    );
    expect(currentUpdate.set).toHaveBeenCalledWith(
      expect.objectContaining({
        revokedAt: expect.any(Date),
        replacedBySessionId: '77777777-7777-4777-8777-777777777777',
        lastUsedAt: expect.any(Date),
      }),
    );
    expect(rotated).toMatchObject({
      sessionId: '77777777-7777-4777-8777-777777777777',
      remember: true,
      refreshToken: 'refresh-new',
    });
  });

  it('rejects when the current session is missing or already revoked', async () => {
    const executor = {
      select: vi.fn(() => chain([])),
      update: vi.fn(),
      insert: vi.fn(),
    };
    const { service } = makeService({});

    await expect(
      service.revokeOtherSessionsAndRotateCurrent(
        executor as never,
        7,
        'missing',
        request,
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(executor.update).not.toHaveBeenCalled();
    expect(executor.insert).not.toHaveBeenCalled();
  });
});

describe('SessionService logout and revocation helpers', () => {
  it('returns no targets when logout has no matching session or refresh token', async () => {
    const tx = {
      select: vi.fn(() => chain([])),
      update: vi.fn(),
    };
    const { service } = makeService({ db: transactionalDb(tx) });

    await expect(
      service.revokeSessionsForLogout({
        sessionId: 'missing',
        refreshToken: 'missing',
      }),
    ).resolves.toEqual({ userId: null, sessionIds: [] });
    expect(tx.update).not.toHaveBeenCalled();

    await expect(service.revokeSessionsForLogout({})).resolves.toEqual({
      userId: null,
      sessionIds: [],
    });
  });

  it('revokes all token families referenced by session id and refresh token', async () => {
    const row = sessionRow();
    const updateBuilder = chain([{ id: 'session-a' }, { id: 'session-b' }]);
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce(chain([row]))
        .mockReturnValueOnce(chain([row])),
      update: vi.fn(() => updateBuilder),
    };
    const { service, tokens } = makeService({ db: transactionalDb(tx) });

    const result = await service.revokeSessionsForLogout({
      sessionId: row.id,
      refreshToken: 'refresh',
    });

    expect(tokens.hashRefreshToken).toHaveBeenCalledWith('refresh');
    expect(updateBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({ revokedAt: expect.any(Date) }),
    );
    expect(result).toEqual({
      userId: 7,
      sessionIds: ['session-a', 'session-b'],
    });
  });

  it('revokes a single session and all user sessions with optional exception', async () => {
    const updateBuilder = chain([]);
    const update = vi.fn(() => updateBuilder);
    const { service } = makeService({ db: { update } });

    await service.revokeSession('session-a');
    expect(updateBuilder.where).toHaveBeenCalledTimes(1);

    await service.revokeAllForUser(7);
    await service.revokeAllForUser(7, 'session-a');

    const dialect = new PgDialect();
    const whereCalls = (updateBuilder.where as ReturnType<typeof vi.fn>).mock
      .calls;
    const withoutException = dialect.sqlToQuery(
      whereCalls[1]?.[0] as never,
    ).sql;
    const withException = dialect.sqlToQuery(whereCalls[2]?.[0] as never).sql;
    expect(withoutException).toContain('"user_id" =');
    expect(withoutException).not.toContain('<>');
    expect(withException).toContain('<>');

    const customExecutor = { update: vi.fn(() => chain([])) };
    await service.revokeAllForUser(7, undefined, customExecutor as never);
    expect(customExecutor.update).toHaveBeenCalledTimes(1);
  });

  it('deletes expired and old revoked sessions and returns the deleted count', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-01T00:00:00.000Z'));
    const deleteBuilder = chain([{ id: 'a' }, { id: 'b' }]);
    const deleteFn = vi.fn(() => deleteBuilder);
    const { service } = makeService({ db: { delete: deleteFn } });

    const deleted = await service.deleteExpiredSessions();

    expect(deleted).toBe(2);
    const dialect = new PgDialect();
    const compiled = dialect.sqlToQuery(
      (deleteBuilder.where as ReturnType<typeof vi.fn>).mock
        .calls[0]?.[0] as never,
    );
    expect(compiled.sql).toContain('"expires_at" <');
    expect(compiled.sql).toContain('"revoked_at" <');
    expect(compiled.sql).toContain('is not null');

    await service.deleteExpiredSessions(
      new Date('2026-04-01T00:00:00.000Z'),
      7,
    );
    expect(deleteFn).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
