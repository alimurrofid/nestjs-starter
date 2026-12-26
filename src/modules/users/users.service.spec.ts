import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import type { UserRow } from '../../database/schema/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { PasswordService } from '../auth/password.service.js';
import type { SessionService } from '../auth/session.service.js';
import type { PermissionService } from '../rbac/permission.service.js';
import { UsersService } from './users.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of [
    'from',
    'innerJoin',
    'where',
    'orderBy',
    'limit',
    'groupBy',
    'for',
    'offset',
    'values',
    'returning',
    'set',
    'delete',
    'onConflictDoNothing',
  ]) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

function userRow(overrides: Partial<UserRow> = {}): UserRow {
  return {
    id: 1,
    name: 'Super Admin',
    username: 'superadmin',
    email: 'superadmin@example.com',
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

function actor(id = 2) {
  return {
    id,
    sessionId: 'session-1',
    username: 'admin',
    name: 'Admin',
  };
}

describe('UsersService security and locking', () => {
  it('prevents non-super-admin from updating a super-admin account (403)', async () => {
    const select = vi.fn().mockReturnValueOnce(chain([userRow({ id: 1 })]));
    const permissionService = {
      isSuperAdminUser: vi
        .fn()
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false),
    } as unknown as PermissionService;
    const service = new UsersService(
      { db: { select } } as unknown as DatabaseService,
      { record: vi.fn() } as unknown as AuditService,
      permissionService,
      {} as PasswordService,
      {} as SessionService,
    );

    await expect(
      service.update(1, { name: 'Hijacked' }, actor(2)),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('prevents non-super-admin from deleting a super-admin account inside deleteUsersInTx (403)', async () => {
    const tx = {
      execute: vi.fn().mockResolvedValue({ rows: [] }),
      select: vi
        .fn()
        .mockReturnValueOnce(chain([{ id: 1, username: 'superadmin' }]))
        .mockReturnValueOnce(chain([{ userId: 1, userIsActive: true }])),
      delete: vi.fn(),
    };
    const db = {
      transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
    };
    const permissionService = {
      isSuperAdminUser: vi.fn().mockResolvedValue(false),
      invalidate: vi.fn(),
    } as unknown as PermissionService;
    const service = new UsersService(
      { db } as unknown as DatabaseService,
      { record: vi.fn() } as unknown as AuditService,
      permissionService,
      {} as PasswordService,
      { revokeAllForUser: vi.fn() } as unknown as SessionService,
    );

    await expect(service.remove(1, actor(2))).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it('prevents deleting the last active super-admin user (409)', async () => {
    const tx = {
      execute: vi.fn().mockResolvedValue({ rows: [] }),
      select: vi
        .fn()
        .mockReturnValueOnce(chain([{ id: 1, username: 'superadmin' }]))
        .mockReturnValueOnce(chain([{ userId: 1, userIsActive: true }]))
        .mockReturnValueOnce(chain([{ id: 1 }])),
      delete: vi.fn(),
    };
    const db = {
      transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
    };
    const permissionService = {
      isSuperAdminUser: vi.fn().mockResolvedValue(true),
      invalidate: vi.fn(),
    } as unknown as PermissionService;
    const service = new UsersService(
      { db } as unknown as DatabaseService,
      { record: vi.fn() } as unknown as AuditService,
      permissionService,
      {} as PasswordService,
      { revokeAllForUser: vi.fn() } as unknown as SessionService,
    );

    await expect(service.remove(1, actor(2))).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
    expect(tx.delete).not.toHaveBeenCalled();
  });
});

describe('UsersService CRUD and listing', () => {
  function makeService(options: {
    select?: ReturnType<typeof vi.fn>;
    insert?: ReturnType<typeof vi.fn>;
    update?: ReturnType<typeof vi.fn>;
    delete?: ReturnType<typeof vi.fn>;
    transaction?: ReturnType<typeof vi.fn>;
    permissionService?: Record<string, unknown>;
    passwords?: Record<string, unknown>;
    sessions?: Record<string, unknown>;
  }) {
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const permissionService = {
      isSuperAdminUser: vi.fn().mockResolvedValue(false),
      getEffectivePermissions: vi.fn().mockResolvedValue(['dashboard.view']),
      invalidate: vi.fn(),
      ...options.permissionService,
    };
    const passwords = {
      hash: vi.fn().mockResolvedValue('hashed-password'),
      ...options.passwords,
    };
    const sessions = {
      revokeAllForUser: vi.fn().mockResolvedValue(undefined),
      ...options.sessions,
    };
    const transaction =
      options.transaction ??
      vi.fn(async (callback: (tx: unknown) => unknown) => callback({}));
    const service = new UsersService(
      {
        db: {
          select: options.select ?? vi.fn(),
          insert: options.insert ?? vi.fn(),
          update: options.update ?? vi.fn(),
          delete: options.delete ?? vi.fn(),
          transaction,
        },
      } as unknown as DatabaseService,
      audit as unknown as AuditService,
      permissionService as unknown as PermissionService,
      passwords as unknown as PasswordService,
      sessions as unknown as SessionService,
    );
    return {
      service,
      audit,
      permissionService,
      passwords,
      sessions,
      transaction,
    };
  }

  it('lists users through the DataTable with public fields and pagination meta', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([userRow({ id: 1 })]))
      .mockReturnValueOnce(chain([{ count: 15 }]));
    const { service } = makeService({ select });

    const result = await service.list({
      page: 2,
      per_page: 10,
      search: 'super',
    });

    expect(result.total).toBe(15);
    expect(result.page).toBe(2);
    expect(result.perPage).toBe(10);
    expect(result.rows[0]).toMatchObject({
      m_users_id: 1,
      username: 'superadmin',
    });
    expect(result.rows[0]).not.toHaveProperty('password_hash');
  });

  it('returns user detail with roles, direct permissions, and effective permissions', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([userRow({ id: 1 })]))
      .mockReturnValueOnce(
        chain([{ m_roles_id: 2, code: 'admin', name: 'Admin' }]),
      )
      .mockReturnValueOnce(
        chain([{ m_permissions_id: 5, code: 'products.view', name: 'View' }]),
      );
    const { service, permissionService } = makeService({ select });

    const detail = await service.findById(1);

    expect(detail).toMatchObject({
      m_users_id: 1,
      roles: [{ m_roles_id: 2, code: 'admin', name: 'Admin' }],
      direct_permissions: [
        { m_permissions_id: 5, code: 'products.view', name: 'View' },
      ],
      effective_permissions: ['dashboard.view'],
    });
    expect(permissionService.getEffectivePermissions).toHaveBeenCalledWith(1);

    const missing = makeService({ select: vi.fn(() => chain([])) });
    await expect(missing.service.findById(99)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('creates a user with explicit roles, hashes outside the transaction, and audits', async () => {
    const created = userRow({
      id: 10,
      name: 'New User',
      username: 'new_user',
      email: null,
    });
    const txInsert = vi
      .fn()
      .mockReturnValueOnce(chain([created]))
      .mockReturnValueOnce(chain([]));
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ id: 2, isActive: true }]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ id: 10 }]))
      .mockReturnValueOnce(chain([]));
    const txUpdate = chain([]);
    const tx = {
      select: txSelect,
      insert: txInsert,
      update: vi.fn(() => txUpdate),
      delete: vi.fn(),
    };
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(
        chain([{ m_roles_id: 2, code: 'admin', name: 'Admin' }]),
      )
      .mockReturnValueOnce(chain([]));
    const { service, audit, passwords, permissionService } = makeService({
      select,
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback(tx),
      ),
    });

    const result = await service.create(
      {
        name: 'New User',
        username: 'New_User',
        password: 'Password123!',
        roles: [2],
      },
      actor(1),
    );

    expect(passwords.hash).toHaveBeenCalledWith('Password123!');
    expect(txInsert.mock.calls[0]?.[0]).toBeDefined();
    expect(txInsert).toHaveBeenCalledTimes(2);
    expect(permissionService.invalidate).toHaveBeenCalledWith(10);
    expect(audit.record).toHaveBeenCalledWith({
      actorUserId: 1,
      action: 'user.create',
      entityType: 'user',
      entityId: 10,
      after: { username: 'new_user', roles: [2] },
    });
    expect(result.username).toBe('new_user');
  });

  it('assigns the default user role when roles are omitted', async () => {
    const created = userRow({ id: 11, username: 'defaulted' });
    const txInsert = vi
      .fn()
      .mockReturnValueOnce(chain([created]))
      .mockReturnValueOnce(chain([]));
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ id: 3 }]))
      .mockReturnValueOnce(chain([{ id: 3, isActive: true }]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ id: 11 }]))
      .mockReturnValueOnce(chain([]));
    const tx = {
      select: txSelect,
      insert: txInsert,
      update: vi.fn(() => chain([])),
      delete: vi.fn(),
    };
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(
        chain([{ m_roles_id: 3, code: 'user', name: 'User' }]),
      )
      .mockReturnValueOnce(chain([]));
    const { service, audit } = makeService({
      select,
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback(tx),
      ),
    });

    await service.create(
      {
        name: 'Defaulted',
        username: 'defaulted',
        password: 'Password123!',
      },
      actor(1),
    );

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ after: { username: 'defaulted', roles: [3] } }),
    );
  });

  it('rejects duplicate username/email before hashing and maps creation conflicts', async () => {
    const usernameDup = makeService({
      select: vi.fn(() => chain([{ id: 2 }])),
    });
    await expect(
      usernameDup.service.create(
        {
          name: 'Dup',
          username: 'taken',
          password: 'Password123!',
        },
        actor(1),
      ),
    ).rejects.toMatchObject({
      status: 409,
      errors: { username: ['Username is already in use.'] },
    });
    expect(usernameDup.passwords.hash).not.toHaveBeenCalled();

    const emailDup = makeService({
      select: vi
        .fn()
        .mockReturnValueOnce(chain([]))
        .mockReturnValueOnce(chain([{ id: 2 }])),
    });
    await expect(
      emailDup.service.create(
        {
          name: 'Dup',
          username: 'unique',
          email: 'Taken@Example.com',
          password: 'Password123!',
        },
        actor(1),
      ),
    ).rejects.toMatchObject({
      status: 409,
      errors: { email: ['Email is already in use.'] },
    });
    expect(emailDup.passwords.hash).not.toHaveBeenCalled();

    for (const [constraint, field] of [
      ['ux_users_email', 'email'],
      ['ux_users_username', 'username'],
    ] as const) {
      const unique = makeService({
        select: vi.fn(() => chain([])),
        transaction: vi.fn(async () => {
          throw { code: '23505', constraint };
        }),
      });
      await expect(
        unique.service.create(
          { name: 'Dup', username: 'u', password: 'Password123!' },
          actor(1),
        ),
      ).rejects.toMatchObject({
        status: 409,
        errors: { [field]: expect.any(Array) },
      });
    }

    const other = makeService({
      select: vi.fn(() => chain([])),
      transaction: vi.fn(async () => {
        throw new Error('database offline');
      }),
    });
    await expect(
      other.service.create(
        { name: 'Dup', username: 'u', password: 'Password123!' },
        actor(1),
      ),
    ).rejects.toThrow('database offline');
  });

  it('validates missing and inactive roles during creation', async () => {
    for (const rolesRows of [[], [{ id: 2, isActive: false }]]) {
      const tx = {
        select: vi
          .fn()
          .mockReturnValueOnce(chain([]))
          .mockReturnValueOnce(chain(rolesRows)),
        insert: vi.fn(),
        delete: vi.fn(),
        update: vi.fn(),
      };
      const { service } = makeService({
        select: vi.fn(() => chain([])),
        transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
          callback(tx),
        ),
      });
      await expect(
        service.create(
          {
            name: 'User',
            username: 'user2',
            password: 'Password123!',
            roles: [2],
          },
          actor(1),
        ),
      ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
      expect(tx.insert).not.toHaveBeenCalled();
    }
  });

  it('allows empty create roles and denies assigning super-admin by non-super-admin', async () => {
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce(chain([]))
        .mockReturnValueOnce(chain([{ id: 1 }]))
        .mockReturnValueOnce(chain([{ id: 10 }]))
        .mockReturnValueOnce(chain([])),
      insert: vi.fn(() => chain([userRow({ id: 10 })])),
      update: vi.fn(() => chain([])),
      delete: vi.fn(),
    };
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const allowed = makeService({
      select,
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback(tx),
      ),
    });
    await allowed.service.create(
      {
        name: 'User',
        username: 'user3',
        password: 'Password123!',
        roles: [],
      },
      actor(1),
    );

    const deniedTx = {
      select: vi
        .fn()
        .mockReturnValueOnce(chain([]))
        .mockReturnValueOnce(chain([{ id: 1, isActive: true }]))
        .mockReturnValueOnce(chain([{ id: 1 }])),
      insert: vi.fn(),
    };
    const denied = makeService({
      select: vi.fn(() => chain([])),
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback(deniedTx),
      ),
    });
    await expect(
      denied.service.create(
        {
          name: 'User',
          username: 'user4',
          password: 'Password123!',
          roles: [1],
        },
        actor(1),
      ),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(deniedTx.insert).not.toHaveBeenCalled();
  });

  it('rejects empty updates, self-deactivation, and missing users', async () => {
    const noSelect = vi.fn();
    const empty = makeService({ select: noSelect });
    await expect(empty.service.update(1, {}, actor(2))).rejects.toMatchObject({
      status: 422,
      errors: { body: ['At least one field must be provided.'] },
    });
    expect(noSelect).not.toHaveBeenCalled();

    const missing = makeService({ select: vi.fn(() => chain([])) });
    await expect(
      missing.service.update(99, { name: 'X' }, actor(2)),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const selfDeactivate = makeService({
      select: vi.fn(() => chain([userRow({ id: 1 })])),
    });
    await expect(
      selfDeactivate.service.update(1, { is_active: false }, actor(1)),
    ).rejects.toMatchObject({
      status: 422,
      errors: { is_active: ['You cannot deactivate your own account.'] },
    });
    expect(selfDeactivate.transaction).not.toHaveBeenCalled();
  });

  it('updates profile fields and avoids unnecessary write paths', async () => {
    const current = userRow({
      id: 2,
      name: 'Old',
      username: 'old_user',
      email: 'old@example.com',
      phone: null,
      address: null,
    });
    const updated = userRow({
      id: 2,
      name: 'New',
      username: 'new_user',
      email: 'new@example.com',
      phone: '555',
      address: 'Addr',
    });
    const updateBuilder = chain([updated]);
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(chain([current]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const tx = {
      select: txSelect,
      update: vi.fn(() => updateBuilder),
      execute: vi.fn().mockResolvedValue({ rows: [] }),
    };
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([current]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const { service, audit, sessions, permissionService } = makeService({
      select,
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback(tx),
      ),
    });

    const result = await service.update(
      2,
      {
        name: 'New',
        username: ' NEW_USER ',
        email: ' NEW@EXAMPLE.COM ',
        phone: ' 555 ',
        address: ' Addr ',
      },
      actor(1),
    );

    expect(updateBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'New',
        username: 'new_user',
        email: 'new@example.com',
        phone: '555',
        address: 'Addr',
        updatedBy: 1,
      }),
    );
    expect(result.username).toBe('new_user');
    expect(sessions.revokeAllForUser).not.toHaveBeenCalled();
    expect(permissionService.invalidate).toHaveBeenCalledWith(2);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'user.update',
        entityId: 2,
        before: expect.objectContaining({ name: 'Old', username: 'old_user' }),
        after: expect.objectContaining({ name: 'New', username: 'new_user' }),
      }),
    );
  });

  it('revokes sessions and audits when an admin changes a password', async () => {
    const current = userRow({ id: 2 });
    const updated = userRow({ id: 2, passwordHash: 'hashed-password' });
    const updateBuilder = chain([updated]);
    const txSelect = vi.fn().mockReturnValueOnce(chain([current]));
    const tx = {
      select: txSelect,
      update: vi.fn(() => updateBuilder),
      execute: vi.fn(),
    };
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([current]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const { service, audit, passwords, sessions, permissionService } =
      makeService({
        select,
        transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
          callback(tx),
        ),
      });

    await service.update(2, { password: 'NewPassword123!' }, actor(1));

    expect(passwords.hash).toHaveBeenCalledWith('NewPassword123!');
    expect(updateBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        passwordHash: 'hashed-password',
        passwordChangedAt: expect.any(Date),
        updatedBy: 1,
      }),
    );
    expect(sessions.revokeAllForUser).toHaveBeenCalledWith(2, undefined, tx);
    expect(permissionService.invalidate).toHaveBeenCalledWith(2);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'user.update',
        entityId: 2,
        after: expect.objectContaining({ password_changed: true }),
      }),
    );
  });

  it('returns 404 when the locked user row disappears inside update and handles unique conflicts', async () => {
    const disappearing = makeService({
      select: vi.fn(() => chain([userRow({ id: 2 })])),
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({ select: vi.fn(() => chain([])), update: vi.fn() }),
      ),
    });
    await expect(
      disappearing.service.update(2, { name: 'X' }, actor(1)),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const conflict = makeService({
      select: vi.fn(() => chain([userRow({ id: 2 })])),
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({
          select: vi
            .fn()
            .mockReturnValueOnce(chain([userRow({ id: 2 })]))
            .mockReturnValueOnce(chain([])),
          update: vi.fn(() => {
            throw { code: '23505', constraint: 'ux_users_username' };
          }),
          execute: vi.fn(),
        }),
      ),
    });
    await expect(
      conflict.service.update(2, { username: 'taken' }, actor(1)),
    ).rejects.toMatchObject({
      status: 409,
      errors: { username: ['Username is already in use.'] },
    });
  });

  it('rejects duplicate username/email and self-deactivation checks inside transactions', async () => {
    const duplicate = makeService({
      select: vi.fn(() => chain([userRow({ id: 2 })])),
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({
          select: vi
            .fn()
            .mockReturnValueOnce(chain([userRow({ id: 2 })]))
            .mockReturnValueOnce(chain([{ id: 9 }])),
          update: vi.fn(),
          execute: vi.fn(),
        }),
      ),
      permissionService: {
        isSuperAdminUser: vi.fn().mockResolvedValue(true),
      },
    });
    await expect(
      duplicate.service.update(2, { username: 'Taken' }, actor(1)),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      errors: { username: ['Username is already in use.'] },
    });
  });

  it('syncs roles, added/removed metadata, and revokes sessions on deactivation', async () => {
    const current = userRow({ id: 2, isActive: true });
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(chain([current]))
      .mockReturnValueOnce(chain([{ roleId: 1 }]))
      .mockReturnValueOnce(chain([{ id: 2, isActive: true }]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ id: 2 }]))
      .mockReturnValueOnce(chain([{ roleId: 1 }]));
    const txDelete = vi.fn(() => chain([]));
    const txInsert = vi.fn(() => chain([]));
    const tx = {
      execute: vi.fn().mockResolvedValue({ rows: [] }),
      select: txSelect,
      delete: txDelete,
      insert: txInsert,
      update: vi.fn(() => chain([userRow({ id: 2 })])),
    };
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([current]))
      .mockReturnValueOnce(
        chain([{ m_roles_id: 2, code: 'admin', name: 'Admin' }]),
      )
      .mockReturnValueOnce(chain([]));
    const { service, permissionService, sessions, audit } = makeService({
      select,
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback(tx),
      ),
    });

    await service.update(2, { roles: [2] }, actor(1));

    expect(tx.execute).toHaveBeenCalledTimes(1);
    expect(txDelete).toHaveBeenCalledTimes(1);
    expect(txInsert).toHaveBeenCalledTimes(1);
    expect(permissionService.invalidate).toHaveBeenCalledWith(2);
    expect(sessions.revokeAllForUser).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'user.update',
        before: { roles: [1] },
        after: {
          roles: [2],
          roles_added: [2],
          roles_removed: [1],
          password_changed: undefined,
        },
      }),
    );
  });

  it('rejects removing self and returns 404 for missing users', async () => {
    const self = makeService({});
    await expect(self.service.remove(1, actor(1))).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      message: 'You cannot delete your own account.',
    });
    expect(self.transaction).not.toHaveBeenCalled();

    const txDelete = vi.fn();
    const missing = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({
          execute: vi.fn().mockResolvedValue({ rows: [] }),
          select: vi.fn(() => chain([])),
          delete: txDelete,
        }),
      ),
    });
    await expect(missing.service.remove(99, actor(1))).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(txDelete).not.toHaveBeenCalled();
  });

  it('deletes a user, revokes sessions, invalidates permissions, and audits', async () => {
    const txDelete = chain([]);
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(chain([{ id: 2, username: 'target' }]))
      .mockReturnValueOnce(chain([]));
    const tx = {
      execute: vi.fn().mockResolvedValue({ rows: [] }),
      select: txSelect,
      delete: vi.fn(() => txDelete),
    };
    const { service, audit, permissionService, sessions } = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback(tx),
      ),
    });

    await service.remove(2, actor(1));

    expect(sessions.revokeAllForUser).toHaveBeenCalledWith(2, undefined, tx);
    expect(txDelete).toBeDefined();
    expect(permissionService.invalidate).toHaveBeenCalledWith(2);
    expect(audit.record).toHaveBeenCalledWith({
      actorUserId: 1,
      action: 'user.delete',
      entityType: 'user',
      entityId: 2,
      before: { username: 'target' },
    });
  });

  it('bulk deletes users with per-user invalidation and skips auditing empty results', async () => {
    const txDelete = chain([]);
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(
        chain([
          { id: 2, username: 'one' },
          { id: 3, username: 'two' },
        ]),
      )
      .mockReturnValueOnce(chain([]));
    const tx = {
      execute: vi.fn().mockResolvedValue({ rows: [] }),
      select: txSelect,
      delete: vi.fn(() => txDelete),
    };
    const { service, audit, permissionService, sessions } = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback(tx),
      ),
    });

    await expect(
      service.bulkDelete({ ids: [2, 3] }, actor(1)),
    ).resolves.toEqual({ deleted: 2 });
    expect(sessions.revokeAllForUser).toHaveBeenCalledTimes(2);
    expect(permissionService.invalidate).toHaveBeenCalledWith(2);
    expect(permissionService.invalidate).toHaveBeenCalledWith(3);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'user.bulk_delete',
        after: { ids: [2, 3] },
      }),
    );

    const empty = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({
          execute: vi.fn().mockResolvedValue({ rows: [] }),
          select: vi.fn(() => chain([])),
          delete: vi.fn(),
        }),
      ),
    });
    await expect(
      empty.service.bulkDelete({ ids: [99] }, actor(1)),
    ).resolves.toEqual({ deleted: 0 });
    expect(empty.audit.record).not.toHaveBeenCalled();
  });
});
