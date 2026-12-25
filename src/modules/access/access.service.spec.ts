import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { DatabaseService } from '../../database/database.service.js';
import type { UserRow } from '../../database/schema/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { PermissionService } from '../rbac/permission.service.js';

const { runDataTableMock } = vi.hoisted(() => ({
  runDataTableMock: vi.fn(),
}));

vi.mock('../../common/query/data-table.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../common/query/data-table.js')>();
  return {
    ...actual,
    runDataTable: runDataTableMock,
  };
});

import { AccessService, buildRolesFilterCondition } from './access.service.js';

const dialect = new PgDialect();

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

function userRow(): UserRow {
  return {
    id: 1,
    name: 'Admin',
    username: 'admin',
    email: 'admin@example.com',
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
  };
}

function fakeDatabase(
  select: ReturnType<typeof vi.fn>,
  execute: ReturnType<typeof vi.fn>,
) {
  return { db: { select, execute } } as unknown as DatabaseService;
}

function writeChain() {
  const builder: Record<string, unknown> = {};
  for (const method of [
    'select',
    'delete',
    'insert',
    'values',
    'where',
    'returning',
    'set',
    'for',
    'onConflictDoNothing',
    'orderBy',
    'innerJoin',
    'from',
    'limit',
  ]) {
    builder[method] = vi.fn(() => builder);
  }
  builder.execute = vi.fn().mockResolvedValue({ rows: [] });
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve([]).then(resolve);
  return builder;
}

function transactionalDatabase(
  select: ReturnType<typeof vi.fn>,
  transaction?: ReturnType<typeof vi.fn>,
  txSelect?: ReturnType<typeof vi.fn>,
): DatabaseService {
  const tx = writeChain();
  if (txSelect) tx.select = txSelect;
  return {
    db: {
      select,
      execute: vi.fn(),
      transaction:
        transaction ??
        vi.fn(async (callback: (executor: unknown) => unknown) => callback(tx)),
    },
  } as unknown as DatabaseService;
}

function actor() {
  return {
    id: 1,
    sessionId: 'session-1',
    username: 'admin',
    name: 'Admin',
  };
}

describe('AccessService', () => {
  beforeEach(() => {
    runDataTableMock.mockReset();
  });

  it('loads effective permissions for the whole page in one query', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(
        chain([{ userId: 1, m_roles_id: 2, code: 'admin', name: 'Admin' }]),
      )
      .mockReturnValueOnce(chain([{ userId: 1, permissionId: 5 }]));
    const execute = vi.fn().mockResolvedValue({
      rows: [
        { user_id: 1, permission_code: 'dashboard.view' },
        { user_id: 1, permission_code: 'products.view' },
      ],
    });
    const getEffectivePermissions = vi.fn();
    const service = new AccessService(
      fakeDatabase(select, execute),
      { record: vi.fn() } as unknown as AuditService,
      { getEffectivePermissions } as unknown as PermissionService,
    );
    runDataTableMock.mockResolvedValue({
      rows: [userRow()],
      total: 1,
      page: 1,
      perPage: 10,
    });

    const result = await service.listUserAccess({ page: 1, per_page: 10 });

    expect(execute).toHaveBeenCalledTimes(1);
    expect(getEffectivePermissions).not.toHaveBeenCalled();
    expect(runDataTableMock).toHaveBeenCalledWith(
      expect.objectContaining({
        columns: expect.not.objectContaining({
          passwordHash: expect.anything(),
        }),
      }),
    );
    expect(result.rows[0]?.effective_permissions).toEqual([
      'dashboard.view',
      'products.view',
    ]);
  });

  it('includes all active permission ids for super-admin role in listRolePermissions', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(
        chain([
          {
            id: 1,
            code: 'super_admin',
            name: 'Super Admin',
            isActive: true,
            isSuperAdmin: true,
          },
          {
            id: 2,
            code: 'admin',
            name: 'Admin',
            isActive: true,
            isSuperAdmin: false,
          },
        ]),
      )
      .mockReturnValueOnce(chain([{ roleId: 2, permissionId: 5 }]))
      .mockReturnValueOnce(chain([{ id: 10 }, { id: 5 }]))
      .mockReturnValueOnce(
        chain([
          { roleId: 1, count: 1 },
          { roleId: 2, count: 2 },
        ]),
      );
    const service = new AccessService(
      fakeDatabase(select, vi.fn()),
      { record: vi.fn() } as unknown as AuditService,
      { getEffectivePermissions: vi.fn() } as unknown as PermissionService,
    );

    const result = await service.listRolePermissions();

    expect(result[0]?.permission_ids).toEqual([5, 10]);
    expect(result[1]?.permission_ids).toEqual([5]);
  });

  it('sorts role permission ids before returning them', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(
        chain([
          {
            id: 2,
            code: 'admin',
            name: 'Admin',
            isActive: true,
            isSuperAdmin: false,
          },
        ]),
      )
      .mockReturnValueOnce(
        chain([
          { roleId: 2, permissionId: 5 },
          { roleId: 2, permissionId: 1 },
        ]),
      )
      .mockReturnValueOnce(chain([{ roleId: 2, count: 3 }]));
    const service = new AccessService(
      fakeDatabase(select, vi.fn()),
      { record: vi.fn() } as unknown as AuditService,
      { getEffectivePermissions: vi.fn() } as unknown as PermissionService,
    );

    const result = await service.listRolePermissions();

    expect(result[0]?.permission_ids).toEqual([1, 5]);
  });

  it('lists paginated role permissions with server-side filters and super-admin ids', async () => {
    runDataTableMock.mockResolvedValue({
      rows: [
        {
          id: 1,
          code: 'super_admin',
          name: 'Super Admin',
          isActive: true,
          isSuperAdmin: true,
        },
        {
          id: 2,
          code: 'admin',
          name: 'Admin',
          isActive: true,
          isSuperAdmin: false,
        },
      ],
      total: 25,
      page: 2,
      perPage: 10,
    });
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([{ roleId: 2, permissionId: 5 }]))
      .mockReturnValueOnce(chain([{ id: 10 }, { id: 5 }]))
      .mockReturnValueOnce(
        chain([
          { roleId: 1, count: 1 },
          { roleId: 2, count: 2 },
        ]),
      );
    const service = new AccessService(
      fakeDatabase(select, vi.fn()),
      { record: vi.fn() } as unknown as AuditService,
      { getEffectivePermissions: vi.fn() } as unknown as PermissionService,
    );

    const result = await service.listRolePermissionsTable({
      page: 2,
      per_page: 10,
      search: 'admin',
    });

    expect(runDataTableMock).toHaveBeenCalledWith(
      expect.objectContaining({
        query: expect.objectContaining({
          page: 2,
          per_page: 10,
          search: 'admin',
        }),
        config: expect.objectContaining({
          defaultSort: 'name',
          defaultDir: 'asc',
        }),
      }),
    );
    expect(result.total).toBe(25);
    expect(result.page).toBe(2);
    expect(result.rows[0]?.permission_ids).toEqual([5, 10]);
    expect(result.rows[0]?.permissions_count).toBe(2);
    expect(result.rows[1]?.permission_ids).toEqual([5]);
  });

  it('replaces role permissions in a transaction and sorts the response', async () => {
    const role = {
      id: 2,
      code: 'admin',
      name: 'Admin',
      description: null,
      isActive: true,
      isSuperAdmin: false,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    const select = vi.fn().mockReturnValueOnce(chain([{ count: 3 }]));
    const permissionService = {
      invalidateUsersWithRole: vi.fn(),
    } as unknown as PermissionService;
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(chain([role]))
      .mockReturnValueOnce(
        chain([
          { id: 5, isActive: true },
          { id: 1, isActive: true },
        ]),
      )
      .mockReturnValueOnce(chain([{ permissionId: 5 }, { permissionId: 1 }]));
    const service = new AccessService(
      transactionalDatabase(select, undefined, txSelect),
      { record: vi.fn() } as unknown as AuditService,
      permissionService,
    );

    const result = await service.setRolePermissions(
      2,
      { permissions: [5, 1] },
      actor(),
    );

    expect(result.permission_ids).toEqual([1, 5]);
    expect(permissionService.invalidateUsersWithRole).not.toHaveBeenCalled();
  });

  it('reconciles only added and removed role permissions', async () => {
    const role = {
      id: 2,
      code: 'admin',
      name: 'Admin',
      description: null,
      isActive: true,
      isSuperAdmin: false,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    const select = vi.fn().mockReturnValueOnce(chain([{ count: 3 }]));
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(chain([role]))
      .mockReturnValueOnce(
        chain([
          { id: 1, isActive: true },
          { id: 4, isActive: true },
        ]),
      )
      .mockReturnValueOnce(chain([{ permissionId: 1 }, { permissionId: 2 }]));
    const tx = writeChain();
    tx.select = txSelect;
    const permissionService = {
      invalidateUsersWithRole: vi.fn(),
    } as unknown as PermissionService;
    const service = new AccessService(
      {
        db: {
          select,
          execute: vi.fn(),
          transaction: vi.fn(async (callback: (executor: unknown) => unknown) =>
            callback(tx),
          ),
        },
      } as unknown as DatabaseService,
      { record: vi.fn() } as unknown as AuditService,
      permissionService,
    );

    const result = await service.setRolePermissions(
      2,
      { permissions: [1, 4] },
      actor(),
    );

    expect(result.permission_ids).toEqual([1, 4]);
    expect(permissionService.invalidateUsersWithRole).toHaveBeenCalledWith(2);
    expect(tx.delete).toHaveBeenCalled();
    expect(tx.insert).toHaveBeenCalled();
  });

  it('replaces user access in a transaction', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(
        chain([{ m_roles_id: 2, code: 'admin', name: 'Admin' }]),
      );
    const permissionService = {
      isSuperAdminUser: vi.fn().mockResolvedValue(false),
      getEffectivePermissions: vi.fn().mockResolvedValue(['dashboard.view']),
      invalidate: vi.fn(),
    } as unknown as PermissionService;
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(
        chain([
          {
            id: 1,
            name: 'Admin',
            username: 'admin',
            email: null,
            isActive: true,
          },
        ]),
      )
      .mockReturnValueOnce(
        chain([{ id: 2, isActive: true, isSuperAdmin: false }]),
      )
      .mockReturnValueOnce(chain([{ id: 5, isActive: true }]))
      .mockReturnValueOnce(chain([{ roleId: 2 }]))
      .mockReturnValueOnce(chain([{ permissionId: 5 }]));
    const service = new AccessService(
      transactionalDatabase(select, undefined, txSelect),
      { record: vi.fn() } as unknown as AuditService,
      permissionService,
    );

    const result = await service.setUserAccess(
      1,
      { roles: [2], direct_permissions: [5] },
      actor(),
    );

    expect(result.direct_permission_ids).toEqual([5]);
    expect(result.effective_permissions).toEqual(['dashboard.view']);
  });

  it('preserves unchanged inactive user access assignments', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(
        chain([{ m_roles_id: 2, code: 'legacy', name: 'Legacy' }]),
      );
    const permissionService = {
      isSuperAdminUser: vi.fn().mockResolvedValue(false),
      getEffectivePermissions: vi.fn().mockResolvedValue([]),
      invalidate: vi.fn(),
    } as unknown as PermissionService;
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(
        chain([
          {
            id: 1,
            name: 'Admin',
            username: 'admin',
            email: null,
            isActive: true,
          },
        ]),
      )
      .mockReturnValueOnce(
        chain([{ id: 2, isActive: false, isSuperAdmin: false }]),
      )
      .mockReturnValueOnce(chain([{ id: 5, isActive: false }]))
      .mockReturnValueOnce(chain([{ roleId: 2 }]))
      .mockReturnValueOnce(chain([{ permissionId: 5 }]));
    const service = new AccessService(
      transactionalDatabase(select, undefined, txSelect),
      { record: vi.fn() } as unknown as AuditService,
      permissionService,
    );

    const result = await service.setUserAccess(
      1,
      { roles: [2], direct_permissions: [5] },
      actor(),
    );

    expect(result.roles).toEqual([
      { m_roles_id: 2, code: 'legacy', name: 'Legacy' },
    ]);
    expect(result.direct_permission_ids).toEqual([5]);
    expect(permissionService.invalidate).not.toHaveBeenCalled();
  });

  it('rejects non-super-admin assigning super-admin role inside transaction (403)', async () => {
    const select = vi.fn();
    const permissionService = {
      isSuperAdminUser: vi.fn().mockResolvedValue(false),
    } as unknown as PermissionService;
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(
        chain([
          {
            id: 2,
            name: 'Target',
            username: 'target',
            email: null,
            isActive: true,
          },
        ]),
      )
      .mockReturnValueOnce(
        chain([{ id: 1, isActive: true, isSuperAdmin: true }]),
      );
    const service = new AccessService(
      transactionalDatabase(select, undefined, txSelect),
      { record: vi.fn() } as unknown as AuditService,
      permissionService,
    );

    await expect(
      service.setUserAccess(2, { roles: [1], direct_permissions: [] }, actor()),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('rejects user access when a role does not exist', async () => {
    const select = vi.fn();
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(
        chain([
          {
            id: 1,
            name: 'Admin',
            username: 'admin',
            email: null,
            isActive: true,
          },
        ]),
      )
      .mockReturnValueOnce(chain([]));
    const service = new AccessService(
      transactionalDatabase(select, undefined, txSelect),
      { record: vi.fn() } as unknown as AuditService,
      { isSuperAdminUser: vi.fn() } as unknown as PermissionService,
    );

    await expect(
      service.setUserAccess(
        1,
        { roles: [99], direct_permissions: [] },
        actor(),
      ),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
  });

  it('handles listRolePermissions empty list and setRolePermissions guard checks', async () => {
    const emptySelect = vi.fn().mockReturnValueOnce(chain([]));
    const emptyService = new AccessService(
      fakeDatabase(emptySelect, vi.fn()),
      { record: vi.fn() } as unknown as AuditService,
      { getEffectivePermissions: vi.fn() } as unknown as PermissionService,
    );
    await expect(emptyService.listRolePermissions()).resolves.toEqual([]);

    const missingService = new AccessService(
      transactionalDatabase(
        vi.fn(),
        undefined,
        vi.fn(() => chain([])),
      ),
      { record: vi.fn() } as unknown as AuditService,
      { invalidateUsersWithRole: vi.fn() } as unknown as PermissionService,
    );
    await expect(
      missingService.setRolePermissions(99, { permissions: [] }, actor()),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const superService = new AccessService(
      transactionalDatabase(
        vi.fn(),
        undefined,
        vi.fn(() => chain([{ id: 1, isSuperAdmin: true }])),
      ),
      { record: vi.fn() } as unknown as AuditService,
      { invalidateUsersWithRole: vi.fn() } as unknown as PermissionService,
    );
    await expect(
      superService.setRolePermissions(1, { permissions: [] }, actor()),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });

    const inactivePermTxSelect = vi
      .fn()
      .mockReturnValueOnce(chain([{ id: 2, isSuperAdmin: false }]))
      .mockReturnValueOnce(chain([{ id: 5, isActive: false }]))
      .mockReturnValueOnce(chain([]));
    const inactivePermService = new AccessService(
      transactionalDatabase(vi.fn(), undefined, inactivePermTxSelect),
      { record: vi.fn() } as unknown as AuditService,
      { invalidateUsersWithRole: vi.fn() } as unknown as PermissionService,
    );
    await expect(
      inactivePermService.setRolePermissions(2, { permissions: [5] }, actor()),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
  });

  it('preserves unchanged inactive role permissions during reconciliation', async () => {
    const role = {
      id: 2,
      code: 'admin',
      name: 'Admin',
      description: null,
      isActive: true,
      isSuperAdmin: false,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    const select = vi.fn().mockReturnValueOnce(chain([{ count: 1 }]));
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(chain([role]))
      .mockReturnValueOnce(chain([{ id: 5, isActive: false }]))
      .mockReturnValueOnce(chain([{ permissionId: 5 }]));
    const permissionService = {
      invalidateUsersWithRole: vi.fn(),
    } as unknown as PermissionService;
    const service = new AccessService(
      transactionalDatabase(select, undefined, txSelect),
      { record: vi.fn() } as unknown as AuditService,
      permissionService,
    );

    const result = await service.setRolePermissions(
      2,
      { permissions: [5] },
      actor(),
    );

    expect(result.permission_ids).toEqual([5]);
    expect(permissionService.invalidateUsersWithRole).not.toHaveBeenCalled();
  });

  it('rejects self-revoking or removing last active super-admin via setUserAccess (409)', async () => {
    const selfTx = vi.fn().mockReturnValueOnce(
      chain([
        {
          id: 1,
          name: 'Admin',
          username: 'admin',
          email: null,
          isActive: true,
        },
      ]),
    );
    const selfService = new AccessService(
      transactionalDatabase(vi.fn(), undefined, selfTx),
      { record: vi.fn() } as unknown as AuditService,
      {
        isSuperAdminUser: vi.fn().mockResolvedValue(true),
      } as unknown as PermissionService,
    );
    await expect(
      selfService.setUserAccess(
        1,
        { roles: [], direct_permissions: [] },
        actor(),
      ),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });

    const lastTx = vi
      .fn()
      .mockReturnValueOnce(
        chain([
          {
            id: 2,
            name: 'Other',
            username: 'other',
            email: null,
            isActive: true,
          },
        ]),
      )
      .mockReturnValueOnce(chain([]));
    const lastService = new AccessService(
      transactionalDatabase(vi.fn(), undefined, lastTx),
      { record: vi.fn() } as unknown as AuditService,
      {
        isSuperAdminUser: vi.fn().mockResolvedValue(true),
      } as unknown as PermissionService,
    );
    await expect(
      lastService.setUserAccess(
        2,
        { roles: [], direct_permissions: [] },
        actor(),
      ),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
  });

  it('compiles EXISTS-based SQL filters for all supported roles operators', () => {
    for (const filter of [
      { id: 'roles', operator: 'blank' as const },
      { id: 'roles', operator: 'notBlank' as const },
      { id: 'roles', operator: 'contains' as const, value: 'adm' },
      { id: 'roles', operator: 'startsWith' as const, value: 'sup' },
      { id: 'roles', operator: 'endsWith' as const, value: 'min' },
      { id: 'roles', operator: 'equals' as const, value: 'Admin' },
      { id: 'roles', operator: 'equals' as const, value: null },
      { id: 'roles', operator: 'notEquals' as const, value: 'Admin' },
      { id: 'roles', operator: 'notEquals' as const, value: null },
      { id: 'roles', operator: 'in' as const, value: ['super-admin', null] },
      { id: 'roles', operator: 'in' as const, value: [null] },
      { id: 'roles', operator: 'notIn' as const, value: ['admin'] },
      { id: 'roles', operator: 'notIn' as const, value: [null, 'admin'] },
      { id: 'roles', operator: 'notIn' as const, value: [null] },
    ]) {
      const compiled = dialect.sqlToQuery(buildRolesFilterCondition(filter));
      expect(compiled.sql).toContain('r_user_roles');
    }

    expect(() =>
      buildRolesFilterCondition({
        id: 'roles',
        operator: 'gt',
        value: 'admin',
      }),
    ).toThrow();
    expect(() =>
      buildRolesFilterCondition({ id: 'roles', operator: 'in', value: [] }),
    ).toThrow();
  });
});
