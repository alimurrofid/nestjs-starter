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
