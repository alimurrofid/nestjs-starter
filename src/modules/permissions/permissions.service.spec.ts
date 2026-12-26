import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import type { AuditService } from '../audit/audit.service.js';
import type { PermissionService } from '../rbac/permission.service.js';
import { PermissionsService } from './permissions.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of [
    'from',
    'innerJoin',
    'where',
    'limit',
    'groupBy',
    'for',
    'values',
    'returning',
    'orderBy',
    'offset',
    'set',
  ]) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

const actor = {
  id: 1,
  sessionId: 's1',
  username: 'superadmin',
  name: 'Super Admin',
};

describe('PermissionsService', () => {
  it('creates a permission without linking super-admin role and invalidates super-admins', async () => {
    const createdRow = {
      id: 42,
      code: 'reports.export',
      name: 'Export Reports',
      groupName: 'reports',
      description: null,
      isActive: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      createdBy: 1,
      updatedBy: 1,
    };
    const insert = vi.fn(() => chain([createdRow]));
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const permissionService = {
      invalidateSuperAdmins: vi.fn().mockResolvedValue(undefined),
    } as unknown as PermissionService;
    const audit = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditService;

    const service = new PermissionsService(
      { db: { insert, select } } as unknown as DatabaseService,
      audit,
      permissionService,
    );

    const result = await service.create(
      { code: 'reports.export', name: 'Export Reports', group_name: 'reports' },
      actor,
    );

    expect(insert).toHaveBeenCalledTimes(1);
    expect(permissionService.invalidateSuperAdmins).toHaveBeenCalledTimes(1);
    expect(result.group_name).toBe('reports');
  });

  it('locks and deletes an unused permission inside a transaction', async () => {
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce(chain([{ id: 42 }]))
        .mockReturnValueOnce(chain([]))
        .mockReturnValueOnce(chain([]))
        .mockReturnValueOnce(chain([{ count: 0 }])),
      delete: vi.fn(() => chain([{ id: 42, code: 'reports.export' }])),
    };
    const permissionService = {
      invalidateSuperAdmins: vi.fn().mockResolvedValue(undefined),
    } as unknown as PermissionService;
    const audit = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditService;

    const service = new PermissionsService(
      {
        db: {
          transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
        },
      } as unknown as DatabaseService,
      audit,
      permissionService,
    );

    await service.remove(42, actor);

    expect(tx.delete).toHaveBeenCalledTimes(1);
    expect(permissionService.invalidateSuperAdmins).toHaveBeenCalledTimes(1);
  });

  it('rejects permission delete with 409 when used by non-super-admin role', async () => {
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce(chain([{ id: 42 }]))
        .mockReturnValueOnce(chain([{ permissionId: 42 }]))
        .mockReturnValueOnce(chain([]))
        .mockReturnValueOnce(chain([{ count: 0 }])),
      delete: vi.fn(),
    };

    const service = new PermissionsService(
      {
        db: {
          transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
        },
      } as unknown as DatabaseService,
      { record: vi.fn() } as unknown as AuditService,
      { invalidateSuperAdmins: vi.fn() } as unknown as PermissionService,
    );

    await expect(service.remove(42, actor)).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
    expect(tx.delete).not.toHaveBeenCalled();
  });
});

describe('PermissionsService CRUD and listing', () => {
  function row(overrides: Record<string, unknown> = {}) {
    return {
      id: 42,
      code: 'reports.export',
      name: 'Export Reports',
      groupName: 'reports',
      description: null,
      isActive: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: null,
      createdBy: 1,
      updatedBy: 1,
      ...overrides,
    };
  }

  function makeService(options: {
    select?: ReturnType<typeof vi.fn>;
    insert?: ReturnType<typeof vi.fn>;
    update?: ReturnType<typeof vi.fn>;
    transaction?: ReturnType<typeof vi.fn>;
  }) {
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const permissionService = {
      invalidateSuperAdmins: vi.fn().mockResolvedValue(undefined),
      invalidateUsersWithPermission: vi.fn().mockResolvedValue(undefined),
    };
    const service = new PermissionsService(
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

  it('lists permissions with role/user counts and pagination meta', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([row({ id: 42 }), row({ id: 43 })]))
      .mockReturnValueOnce(chain([{ count: 25 }]))
      .mockReturnValueOnce(
        chain([
          { permissionId: 42, count: 3 },
          { permissionId: 43, count: 1 },
        ]),
      )
      .mockReturnValueOnce(
        chain([
          { permissionId: 42, count: 2 },
          { permissionId: 44, count: 5 },
        ]),
      );
    const { service } = makeService({ select });

    const result = await service.list({ page: 2, per_page: 10 });

    expect(result.total).toBe(25);
    expect(result.page).toBe(2);
    expect(result.perPage).toBe(10);
    expect(result.rows[0]).toMatchObject({
      m_permissions_id: 42,
      roles_count: 3,
      users_count: 2,
    });
    expect(result.rows[1]).toMatchObject({
      m_permissions_id: 43,
      roles_count: 1,
      users_count: 0,
    });
  });

  it('trims description and handles unique/non-unique create errors', async () => {
    const insertBuilder = chain([
      row({ description: 'Exports', isActive: false }),
    ]);
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([{ permissionId: 42, count: 1 }]))
      .mockReturnValueOnce(chain([{ permissionId: 42, count: 2 }]));
    const { service, permissionService, audit } = makeService({
      insert: vi.fn(() => insertBuilder),
      select,
    });

    const result = await service.create(
      {
        code: 'reports.export',
        name: 'Export Reports',
        group_name: 'reports',
        description: '  Exports  ',
        is_active: false,
      },
      actor,
    );
    expect(insertBuilder.values).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Exports',
        isActive: false,
        createdBy: 1,
        updatedBy: 1,
      }),
    );
    expect(result).toMatchObject({ roles_count: 1, users_count: 2 });
    expect(permissionService.invalidateSuperAdmins).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'permission.create', entityId: 42 }),
    );

    const unique = makeService({
      insert: vi.fn(() => {
        throw { code: '23505' };
      }),
    });
    await expect(
      unique.service.create(
        { code: 'dup', name: 'Dup', group_name: 'g' },
        actor,
      ),
    ).rejects.toMatchObject({
      status: 409,
      errors: { code: ['Permission code is already in use.'] },
    });
    expect(unique.audit.record).not.toHaveBeenCalled();

    const other = makeService({
      insert: vi.fn(() => {
        throw new Error('database offline');
      }),
    });
    await expect(
      other.service.create({ code: 'x', name: 'X', group_name: 'g' }, actor),
    ).rejects.toThrow('database offline');
  });

  it('validates updates, invalidates affected users only for is_active changes, and audits', async () => {
    const missing = makeService({ select: vi.fn(() => chain([])) });
    await expect(
      missing.service.update(99, { name: 'X' }, actor),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const emptyUpdate = vi.fn();
    const empty = makeService({
      select: vi.fn(() => chain([row()])),
      update: emptyUpdate,
    });
    await expect(empty.service.update(42, {}, actor)).rejects.toMatchObject({
      status: 422,
      errors: { body: ['At least one field must be provided.'] },
    });
    expect(emptyUpdate).not.toHaveBeenCalled();

    const current = row();
    const updated = row({
      name: 'Updated',
      groupName: 'new-group',
      description: null,
      isActive: false,
    });
    const updateBuilder = chain([updated]);
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([current]))
      .mockReturnValueOnce(chain([{ permissionId: 42, count: 1 }]))
      .mockReturnValueOnce(chain([{ permissionId: 42, count: 2 }]));
    const { service, permissionService, audit } = makeService({
      select,
      update: vi.fn(() => updateBuilder),
    });

    const result = await service.update(
      42,
      {
        name: 'Updated',
        group_name: 'new-group',
        description: '   ',
        is_active: false,
      },
      actor,
    );

    expect(updateBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Updated',
        groupName: 'new-group',
        description: null,
        isActive: false,
        updatedBy: 1,
      }),
    );
    expect(
      permissionService.invalidateUsersWithPermission,
    ).toHaveBeenCalledWith(42);
    expect(result.is_active).toBe(false);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'permission.update', entityId: 42 }),
    );

    const metadataSelect = vi
      .fn()
      .mockReturnValueOnce(chain([row()]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const metadata = makeService({
      select: metadataSelect,
      update: vi.fn(() => chain([row({ name: 'Meta' })])),
    });
    await metadata.service.update(42, { name: 'Meta' }, actor);
    expect(
      metadata.permissionService.invalidateUsersWithPermission,
    ).not.toHaveBeenCalled();

    const lost = makeService({
      select: vi.fn(() => chain([row()])),
      update: vi.fn(() => chain([])),
    });
    await expect(
      lost.service.update(42, { name: 'Missing' }, actor),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('rejects permission delete when directly assigned or used by a menu', async () => {
    const directSelect = vi
      .fn()
      .mockReturnValueOnce(chain([{ id: 42 }]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ permissionId: 42 }]))
      .mockReturnValueOnce(chain([{ count: 0 }]));
    const direct = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({ select: directSelect, delete: vi.fn() }),
      ),
    });
    await expect(direct.service.remove(42, actor)).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });

    const menuSelect = vi
      .fn()
      .mockReturnValueOnce(chain([{ id: 42 }]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ count: 1 }]));
    const menuDelete = vi.fn();
    const menu = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({ select: menuSelect, delete: menuDelete }),
      ),
    });
    await expect(menu.service.remove(42, actor)).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
    expect(menuDelete).not.toHaveBeenCalled();

    const notFoundDelete = vi.fn();
    const notFound = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({
          select: vi.fn(() => chain([])),
          delete: notFoundDelete,
        }),
      ),
    });
    await expect(notFound.service.remove(99, actor)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(notFoundDelete).not.toHaveBeenCalled();
  });

  it('bulk deletes unused permissions and audits only when rows were deleted', async () => {
    const txSelect = vi
      .fn()
      .mockReturnValueOnce(chain([{ id: 42 }, { id: 43 }]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ count: 0 }]));
    const deleteBuilder = chain([
      { id: 42, code: 'a' },
      { id: 43, code: 'b' },
    ]);
    const { service, permissionService, audit } = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({
          select: txSelect,
          delete: vi.fn(() => deleteBuilder),
        }),
      ),
    });

    await expect(service.bulkDelete({ ids: [42, 43] }, actor)).resolves.toEqual(
      { deleted: 2 },
    );
    expect(permissionService.invalidateSuperAdmins).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'permission.bulk_delete',
        after: { ids: [42, 43] },
      }),
    );

    const empty = makeService({
      transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
        callback({
          select: vi.fn(() => chain([])),
          delete: vi.fn(),
        }),
      ),
    });
    await expect(
      empty.service.bulkDelete({ ids: [99] }, actor),
    ).resolves.toEqual({ deleted: 0 });
    expect(
      empty.permissionService.invalidateSuperAdmins,
    ).not.toHaveBeenCalled();
    expect(empty.audit.record).not.toHaveBeenCalled();
  });
});
