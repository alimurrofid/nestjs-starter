import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import type { RoleRow } from '../../database/schema/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { PermissionService } from '../rbac/permission.service.js';
import { CreateRoleSchema, UpdateRoleSchema } from './roles.dto.js';
import { RolesService } from './roles.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of [
    'from',
    'innerJoin',
    'where',
    'limit',
    'groupBy',
    'orderBy',
    'offset',
    'set',
    'values',
    'returning',
    'for',
  ]) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

function roleRow(overrides: Partial<RoleRow> = {}): RoleRow {
  return {
    id: 42,
    code: 'ops',
    name: 'Operations',
    description: null,
    isActive: true,
    isSuperAdmin: false,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: null,
    createdBy: 1,
    updatedBy: 1,
    ...overrides,
  };
}

const actor = {
  id: 1,
  sessionId: 'session-1',
  username: 'admin',
  name: 'Admin',
};

function makeService(options: {
  select?: ReturnType<typeof vi.fn>;
  insert?: ReturnType<typeof vi.fn>;
  update?: ReturnType<typeof vi.fn>;
  transaction?: ReturnType<typeof vi.fn>;
}) {
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const permissionService = {
    invalidateUsersWithRole: vi.fn().mockResolvedValue(undefined),
  };
  const service = new RolesService(
    {
      db: {
        select: options.select ?? vi.fn(),
        insert: options.insert ?? vi.fn(),
        update: options.update ?? vi.fn(),
        transaction:
          options.transaction ??
          vi.fn(async (callback: (tx: unknown) => unknown) => callback({})),
      },
    } as unknown as DatabaseService,
    audit as unknown as AuditService,
    permissionService as unknown as PermissionService,
  );
  return { service, audit, permissionService };
}

function countsSelect(permissions = 0, users = 0): ReturnType<typeof vi.fn> {
  return vi
    .fn()
    .mockReturnValueOnce(chain([{ roleId: 42, count: permissions }]))
    .mockReturnValueOnce(chain([{ roleId: 42, count: users }]));
}

describe('roles DTO validation', () => {
  it('accepts strict create input and rejects unknown fields and immutable code updates', () => {
    expect(
      CreateRoleSchema.safeParse({ code: 'ops', name: 'Operations' }).success,
    ).toBe(true);
    expect(
      CreateRoleSchema.safeParse({
        code: 'ops',
        name: 'Operations',
        extra: true,
      }).success,
    ).toBe(false);
    expect(UpdateRoleSchema.safeParse({ name: 'Updated' }).success).toBe(true);
    expect(UpdateRoleSchema.safeParse({ code: 'renamed' }).success).toBe(false);
  });
});

describe('RolesService', () => {
  it('creates a role with trimmed fields, default active flag, counts, and audit', async () => {
    const created = roleRow({ description: 'Ops', isActive: false });
    const insertBuilder = chain([created]);
    const insert = vi.fn(() => insertBuilder);
    const { service, audit } = makeService({
      select: countsSelect(2, 1),
      insert,
    });

    const result = await service.create(
      {
        code: 'ops',
        name: 'Operations',
        description: '  Ops  ',
        is_active: false,
      },
      actor,
    );

    expect(insertBuilder.values).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'ops',
        name: 'Operations',
        description: 'Ops',
        isActive: false,
        isSuperAdmin: false,
        createdBy: 1,
        updatedBy: 1,
      }),
    );
    expect(result.permissions_count).toBe(2);
    expect(result.users_count).toBe(1);
    expect(audit.record).toHaveBeenCalledWith({
      actorUserId: 1,
      action: 'role.create',
      entityType: 'role',
      entityId: 42,
      after: { code: 'ops' },
    });
  });

  it('maps unique violations on create to 409 and rethrows other errors', async () => {
    const insertUnique = vi.fn(() => {
      throw { code: '23505' };
    });
    const { service: uniqueService, audit } = makeService({
      insert: insertUnique,
      select: countsSelect(),
    });
    await expect(
      uniqueService.create({ code: 'ops', name: 'Operations' }, actor),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      errors: { code: ['Role code is already in use.'] },
    });
    expect(audit.record).not.toHaveBeenCalled();

    const insertOther = vi.fn(() => {
      throw new Error('database offline');
    });
    const { service: otherService } = makeService({ insert: insertOther });
    await expect(
      otherService.create({ code: 'ops', name: 'Operations' }, actor),
    ).rejects.toThrow('database offline');
  });

  it('rejects an empty update body before writing', async () => {
    const update = vi.fn();
    const { service, audit } = makeService({
      select: vi.fn(() => chain([roleRow()])),
      update,
    });

    await expect(service.update(42, {}, actor)).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
      errors: { body: ['At least one field must be provided.'] },
    });
    expect(update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns 404 when updating a missing role', async () => {
    const update = vi.fn();
    const { service } = makeService({
      select: vi.fn(() => chain([])),
      update,
    });
    await expect(
      service.update(99, { name: 'X' }, actor),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(update).not.toHaveBeenCalled();
  });

  it('prevents deactivating the super-admin role', async () => {
    const update = vi.fn();
    const { service, permissionService } = makeService({
      select: vi.fn(() => chain([roleRow({ isSuperAdmin: true })])),
      update,
    });
    await expect(
      service.update(42, { is_active: false }, actor),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      message: 'The super-admin role cannot be deactivated.',
    });
    expect(update).not.toHaveBeenCalled();
    expect(permissionService.invalidateUsersWithRole).not.toHaveBeenCalled();
  });

  it('updates fields, invalidates users when is_active changes, and audits', async () => {
    const current = roleRow({ description: 'Old' });
    const updated = roleRow({
      name: 'Updated',
      description: null,
      isActive: false,
    });
    const updateBuilder = chain([updated]);
    const update = vi.fn(() => updateBuilder);
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([current]))
      .mockReturnValueOnce(chain([{ roleId: 42, count: 1 }]))
      .mockReturnValueOnce(chain([{ roleId: 42, count: 2 }]));
    const { service, audit, permissionService } = makeService({
      select,
      update,
    });

    const result = await service.update(
      42,
      { name: 'Updated', description: '   ', is_active: false },
      actor,
    );

    expect(updateBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Updated',
        description: null,
        isActive: false,
        updatedBy: 1,
      }),
    );
    expect(permissionService.invalidateUsersWithRole).toHaveBeenCalledWith(42);
    expect(result).toMatchObject({
      name: 'Updated',
      description: null,
      is_active: false,
      users_count: 2,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'role.update',
        entityId: 42,
        after: expect.objectContaining({ name: 'Updated' }),
      }),
    );
  });

  it('does not invalidate permissions when only metadata changes and handles missing update row', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([roleRow()]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const update = vi.fn(() => chain([roleRow({ name: 'Renamed' })]));
    const { service, permissionService } = makeService({ select, update });

    await service.update(42, { name: 'Renamed' }, actor);
    expect(permissionService.invalidateUsersWithRole).not.toHaveBeenCalled();

    const lostSelect = vi.fn(() => chain([roleRow()]));
    const { service: lostService } = makeService({
      select: lostSelect,
      update: vi.fn(() => chain([])),
    });
    await expect(
      lostService.update(42, { name: 'Missing' }, actor),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('returns role detail with sorted permissions and counts', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([roleRow()]))
      .mockReturnValueOnce(
        chain([
          { m_permissions_id: 1, code: 'dashboard.view', name: 'View' },
          { m_permissions_id: 2, code: 'products.view', name: 'Products' },
        ]),
      )
      .mockReturnValueOnce(chain([{ roleId: 42, count: 2 }]))
      .mockReturnValueOnce(chain([{ roleId: 42, count: 3 }]));
    const { service } = makeService({ select });

    const detail = await service.findById(42);

    expect(detail.permissions).toEqual([
      { m_permissions_id: 1, code: 'dashboard.view', name: 'View' },
      { m_permissions_id: 2, code: 'products.view', name: 'Products' },
    ]);
    expect(detail.permissions_count).toBe(2);
    expect(detail.users_count).toBe(3);
  });

  it('returns 404 for a missing role detail', async () => {
    const { service } = makeService({ select: vi.fn(() => chain([])) });
    await expect(service.findById(99)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('lists roles through DataTable with joined counts and pagination metadata', async () => {
    const rowsChain = chain([roleRow({ id: 42 }), roleRow({ id: 43 })]);
    const countChain = chain([{ count: 12 }]);
    const select = vi
      .fn()
      .mockReturnValueOnce(rowsChain)
      .mockReturnValueOnce(countChain)
      .mockReturnValueOnce(
        chain([
          { roleId: 42, count: 2 },
          { roleId: 43, count: 1 },
        ]),
      )
      .mockReturnValueOnce(
        chain([
          { roleId: 42, count: 5 },
          { roleId: 44, count: 9 },
        ]),
      );
    const { service } = makeService({ select });

    const list = await service.list({ page: 2, per_page: 10, search: 'ops' });

    expect(list.total).toBe(12);
    expect(list.page).toBe(2);
    expect(list.perPage).toBe(10);
    expect(list.rows).toHaveLength(2);
    expect(list.rows[0]).toMatchObject({
      m_roles_id: 42,
      permissions_count: 2,
      users_count: 5,
    });
    expect(list.rows[1]).toMatchObject({
      m_roles_id: 43,
      permissions_count: 1,
      users_count: 0,
    });
  });

  it('deletes an unused role in a transaction and audits the deleted code', async () => {
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(
        chain([{ id: 42, code: 'ops', isSuperAdmin: false }]),
      )
      .mockReturnValueOnce(chain([]));
    const txDelete = vi.fn(() => chain([{ id: 42, code: 'ops' }]));
    const { service, audit } = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({ select: txSelect, delete: txDelete }),
      ),
    });

    await service.remove(42, actor);

    expect(txDelete).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith({
      actorUserId: 1,
      action: 'role.delete',
      entityType: 'role',
      entityId: 42,
      before: { code: 'ops' },
    });
  });

  it('returns 404 when deleting a missing role', async () => {
    const txDelete = vi.fn();
    const { service, audit } = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({
          select: vi.fn(() => chain([])),
          delete: txDelete,
        }),
      ),
    });
    await expect(service.remove(99, actor)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(txDelete).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('prevents deleting the super-admin role and assigned roles with 409', async () => {
    const superDelete = vi.fn();
    const { service: superService } = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({
          select: vi.fn(() =>
            chain([{ id: 1, code: 'super-admin', isSuperAdmin: true }]),
          ),
          delete: superDelete,
        }),
      ),
    });
    await expect(superService.remove(1, actor)).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      message: 'The super-admin role cannot be deleted.',
    });
    expect(superDelete).not.toHaveBeenCalled();

    const assignedSelect = vi
      .fn()
      .mockReturnValueOnce(
        chain([{ id: 42, code: 'ops', isSuperAdmin: false }]),
      )
      .mockReturnValueOnce(chain([{ roleId: 42, count: 1 }]));
    const assignedDelete = vi.fn();
    const { service: assignedService } = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({ select: assignedSelect, delete: assignedDelete }),
      ),
    });
    await expect(assignedService.remove(42, actor)).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      message: 'Role is still assigned to users and cannot be deleted.',
    });
    expect(assignedDelete).not.toHaveBeenCalled();
  });

  it('bulk deletes unused roles and skips audit when nothing is deleted', async () => {
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(
        chain([
          { id: 1, code: 'a', isSuperAdmin: false },
          { id: 2, code: 'b', isSuperAdmin: false },
        ]),
      )
      .mockReturnValueOnce(chain([]));
    const txDelete = vi.fn(() =>
      chain([
        { id: 1, code: 'a' },
        { id: 2, code: 'b' },
      ]),
    );
    const { service, audit } = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({ select: txSelect, delete: txDelete }),
      ),
    });

    await expect(service.bulkDelete({ ids: [1, 2] }, actor)).resolves.toEqual({
      deleted: 2,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'role.bulk_delete',
        after: { ids: [1, 2] },
      }),
    );

    const emptyDelete = vi.fn();
    const { service: emptyService, audit: emptyAudit } = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({
          select: vi.fn(() => chain([])),
          delete: emptyDelete,
        }),
      ),
    });
    await expect(
      emptyService.bulkDelete({ ids: [99] }, actor),
    ).resolves.toEqual({ deleted: 0 });
    expect(emptyDelete).not.toHaveBeenCalled();
    expect(emptyAudit.record).not.toHaveBeenCalled();
  });
});
