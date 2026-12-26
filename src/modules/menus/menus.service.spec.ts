import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import type { MenuRow } from '../../database/schema/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { MenuService } from '../rbac/menu.service.js';
import { MenusService } from './menus.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of [
    'from',
    'leftJoin',
    'where',
    'limit',
    'for',
    'groupBy',
    'orderBy',
    'offset',
    'set',
    'values',
    'returning',
  ]) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

function menuRow(overrides: Partial<MenuRow> = {}): MenuRow {
  return {
    id: 5,
    code: 'parent',
    name: 'Parent',
    url: '/parent',
    icon: 'Folder',
    parentId: null,
    permissionId: 10,
    sortOrder: 1,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    createdBy: 1,
    updatedAt: null,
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

function makeService(
  tx: unknown,
  treeForAdmin = vi.fn().mockResolvedValue([]),
) {
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const transaction = vi.fn(async (callback: (executor: unknown) => unknown) =>
    callback(tx),
  );
  const service = new MenusService(
    { db: { transaction } } as unknown as DatabaseService,
    audit as unknown as AuditService,
    { treeForAdmin } as unknown as MenuService,
  );
  return { service, audit, transaction, treeForAdmin };
}

function lockOnlyTx(rows: Record<string, unknown> = {}) {
  return {
    execute: vi.fn().mockResolvedValue({ rows: [] }),
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    ...rows,
  };
}

describe('MenusService.tree', () => {
  it('delegates to MenuService.treeForAdmin with includeInactive', async () => {
    const tree = [{ m_menus_id: 1 }];
    const { service, treeForAdmin } = makeService(
      lockOnlyTx(),
      vi.fn().mockResolvedValue(tree),
    );

    await expect(service.tree(true)).resolves.toBe(tree);
    expect(treeForAdmin).toHaveBeenCalledWith(true);

    await expect(service.tree(false)).resolves.toBe(tree);
    expect(treeForAdmin).toHaveBeenCalledWith(false);
  });
});

describe('MenusService.create', () => {
  it('creates a menu under an active parent, trims nullable fields, and audits', async () => {
    const parent = menuRow({ id: 3, code: 'settings', isActive: true });
    const created = menuRow({
      id: 5,
      code: 'menu.users',
      name: 'Users',
      url: '/users',
      icon: null,
      parentId: 3,
      permissionId: 10,
    });
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([parent]))
      .mockReturnValueOnce(
        chain([{ id: 10, code: 'settings.users.view', isActive: true }]),
      );
    const insertBuilder = chain([created]);
    const tx = lockOnlyTx({
      select,
      insert: vi.fn(() => insertBuilder),
    });
    const { service, audit } = makeService(tx);

    const result = await service.create(
      {
        code: 'menu.users',
        name: 'Users',
        url: '  /users  ',
        icon: '   ',
        parent_id: 3,
        permission_id: 10,
        sort_order: 2,
      },
      actor,
    );

    expect(tx.execute).toHaveBeenCalledTimes(1);
    expect(insertBuilder.values).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'menu.users',
        name: 'Users',
        url: '/users',
        icon: null,
        parentId: 3,
        permissionId: 10,
        sortOrder: 2,
        isActive: true,
        createdBy: 1,
        updatedBy: 1,
      }),
    );
    expect(result).toMatchObject({
      m_menus_id: 5,
      code: 'menu.users',
      permission_code: 'settings.users.view',
      parent_id: 3,
    });
    expect(audit.record).toHaveBeenCalledWith({
      actorUserId: 1,
      action: 'menu.create',
      entityType: 'menu',
      entityId: 5,
      after: { code: 'menu.users' },
    });
  });

  it('creates a root menu with null parent without querying parents', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(
        chain([{ id: 10, code: 'dashboard.view', isActive: true }]),
      );
    const tx = lockOnlyTx({
      select,
      insert: vi.fn(() => chain([menuRow({ parentId: null })])),
    });
    const { service } = makeService(tx);

    await service.create(
      {
        code: 'parent',
        name: 'Parent',
        parent_id: null,
        permission_id: 10,
        sort_order: 1,
        is_active: false,
      },
      actor,
    );

    expect(select).toHaveBeenCalledTimes(1);
  });

  it('rejects missing and inactive parent menus with 422', async () => {
    const missingSelect = vi.fn().mockReturnValueOnce(chain([]));
    const txMissing = lockOnlyTx({ select: missingSelect });
    await expect(
      makeService(txMissing).service.create(
        {
          code: 'child',
          name: 'Child',
          parent_id: 99,
          permission_id: 10,
          sort_order: 0,
        },
        actor,
      ),
    ).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
      errors: { parent_id: ['Parent menu not found.'] },
    });

    const inactiveSelect = vi
      .fn()
      .mockReturnValueOnce(chain([menuRow({ id: 3, isActive: false })]));
    const txInactive = lockOnlyTx({ select: inactiveSelect });
    await expect(
      makeService(txInactive).service.create(
        {
          code: 'child',
          name: 'Child',
          parent_id: 3,
          permission_id: 10,
          sort_order: 0,
        },
        actor,
      ),
    ).rejects.toMatchObject({
      status: 422,
      errors: { parent_id: ['Parent menu is inactive.'] },
    });
  });

  it('rejects missing and inactive permissions with 422', async () => {
    const missingSelect = vi.fn().mockReturnValueOnce(chain([]));
    await expect(
      makeService(lockOnlyTx({ select: missingSelect })).service.create(
        {
          code: 'child',
          name: 'Child',
          permission_id: 10,
          sort_order: 0,
        },
        actor,
      ),
    ).rejects.toMatchObject({
      status: 422,
      errors: { permission_id: ['Permission not found.'] },
    });

    const inactiveSelect = vi
      .fn()
      .mockReturnValueOnce(chain([{ id: 10, code: 'old', isActive: false }]));
    await expect(
      makeService(lockOnlyTx({ select: inactiveSelect })).service.create(
        {
          code: 'child',
          name: 'Child',
          permission_id: 10,
          sort_order: 0,
        },
        actor,
      ),
    ).rejects.toMatchObject({
      status: 422,
      errors: { permission_id: ['Permission is inactive.'] },
    });
  });

  it('maps unique violations to 409 and rethrows other errors', async () => {
    const txUnique = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ id: 10, code: 'dashboard.view', isActive: true }]),
        ),
      insert: vi.fn(() => {
        throw { code: '23505' };
      }),
    });
    const { service, audit } = makeService(txUnique);
    await expect(
      service.create(
        {
          code: 'duplicate',
          name: 'Duplicate',
          permission_id: 10,
          sort_order: 0,
        },
        actor,
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      errors: { code: ['Menu code is already in use.'] },
    });
    expect(audit.record).not.toHaveBeenCalled();

    const txOther = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ id: 10, code: 'dashboard.view', isActive: true }]),
        ),
      insert: vi.fn(() => {
        throw new Error('database offline');
      }),
    });
    await expect(
      makeService(txOther).service.create(
        {
          code: 'menu',
          name: 'Menu',
          permission_id: 10,
          sort_order: 0,
        },
        actor,
      ),
    ).rejects.toThrow('database offline');
  });
});

describe('MenusService.update', () => {
  it('rejects an empty update body before starting a transaction', async () => {
    const tx = lockOnlyTx();
    const { service, transaction, audit } = makeService(tx);
    await expect(service.update(5, {}, actor)).rejects.toMatchObject({
      status: 422,
      errors: { body: ['At least one field must be provided.'] },
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns 404 when the menu does not exist', async () => {
    const tx = lockOnlyTx({
      select: vi.fn().mockReturnValueOnce(chain([])),
    });
    const { service } = makeService(tx);
    await expect(
      service.update(99, { name: 'Missing' }, actor),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('updates fields and audits before/after values with the existing permission code', async () => {
    const current = menuRow({ url: '/old' });
    const updated = menuRow({
      code: 'renamed',
      name: 'Renamed',
      url: '/new',
      icon: null,
      sortOrder: 4,
      isActive: true,
    });
    const updateBuilder = chain([updated]);
    const tx = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: current, permissionCode: 'dashboard.view' }]),
        ),
      update: vi.fn(() => updateBuilder),
    });
    const { service, audit } = makeService(tx);

    const result = await service.update(
      5,
      {
        code: 'renamed',
        name: 'Renamed',
        url: ' /new ',
        icon: '',
        sort_order: 4,
        is_active: true,
      },
      actor,
    );

    expect(updateBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        updatedBy: 1,
        code: 'renamed',
        name: 'Renamed',
        url: '/new',
        icon: null,
        sortOrder: 4,
        isActive: true,
      }),
    );
    expect(result).toMatchObject({
      code: 'renamed',
      permission_code: 'dashboard.view',
      url: '/new',
      icon: null,
    });
    expect(audit.record).toHaveBeenCalledWith({
      actorUserId: 1,
      action: 'menu.update',
      entityType: 'menu',
      entityId: 5,
      before: { code: 'parent' },
      after: {
        code: 'renamed',
        name: 'Renamed',
        url: '/new',
        icon: null,
        parent_id: null,
        permission_id: 10,
        sort_order: 4,
        is_active: true,
      },
    });
  });

  it('rejects making a menu its own parent', async () => {
    const tx = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: null }]),
        ),
    });
    const { service } = makeService(tx);
    await expect(
      service.update(5, { parent_id: 5 }, actor),
    ).rejects.toMatchObject({
      status: 422,
      errors: { parent_id: ['A menu cannot be its own parent.'] },
    });
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('validates parent existence, active state, and descendant cycles', async () => {
    const missingTx = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: null }]),
        )
        .mockReturnValueOnce(chain([])),
    });
    await expect(
      makeService(missingTx).service.update(5, { parent_id: 9 }, actor),
    ).rejects.toMatchObject({
      status: 422,
      errors: { parent_id: ['Parent menu not found.'] },
    });

    const inactiveTx = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: null }]),
        )
        .mockReturnValueOnce(chain([menuRow({ id: 9, isActive: false })])),
    });
    await expect(
      makeService(inactiveTx).service.update(5, { parent_id: 9 }, actor),
    ).rejects.toMatchObject({
      status: 422,
      errors: { parent_id: ['Parent menu is inactive.'] },
    });

    const cycleTx = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: null }]),
        )
        .mockReturnValueOnce(
          chain([menuRow({ id: 7, parentId: 6, isActive: true })]),
        )
        .mockReturnValueOnce(chain([{ parentId: 5 }])),
    });
    await expect(
      makeService(cycleTx).service.update(5, { parent_id: 7 }, actor),
    ).rejects.toMatchObject({
      status: 422,
      errors: {
        parent_id: ['Parent cannot be a descendant of this menu.'],
      },
    });
  });

  it('terminates ancestor walks on corrupted cycles and maps permission codes', async () => {
    const updated = menuRow({ parentId: 7, permissionId: 11 });
    const tx = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: 'old.perm' }]),
        )
        .mockReturnValueOnce(
          chain([menuRow({ id: 7, parentId: 6, isActive: true })]),
        )
        .mockReturnValueOnce(chain([{ parentId: 7 }]))
        .mockReturnValueOnce(chain([{ parentId: 6 }]))
        .mockReturnValueOnce(
          chain([{ id: 11, code: 'new.perm', isActive: true }]),
        ),
      update: vi.fn(() => chain([updated])),
    });
    const { service } = makeService(tx);

    const result = await service.update(
      5,
      { parent_id: 7, permission_id: 11 },
      actor,
    );

    expect(result).toMatchObject({
      parent_id: 7,
      permission_id: 11,
      permission_code: 'new.perm',
    });
  });

  it('rejects missing or inactive permissions on update', async () => {
    const missingTx = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: null }]),
        )
        .mockReturnValueOnce(chain([])),
    });
    await expect(
      makeService(missingTx).service.update(5, { permission_id: 99 }, actor),
    ).rejects.toMatchObject({
      status: 422,
      errors: { permission_id: ['Permission not found.'] },
    });

    const inactiveTx = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: 'old' }]),
        )
        .mockReturnValueOnce(chain([{ id: 10, code: 'old', isActive: false }])),
    });
    await expect(
      makeService(inactiveTx).service.update(5, { permission_id: 10 }, actor),
    ).rejects.toMatchObject({
      status: 422,
      errors: { permission_id: ['Permission is inactive.'] },
    });
  });

  it('prevents deactivating a menu with active children with 409', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ count: 2 }] });
    const tx = lockOnlyTx({
      execute,
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: null }]),
        ),
    });
    const { service, audit } = makeService(tx);

    await expect(
      service.update(5, { is_active: false }, actor),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      errors: {
        is_active: [
          'Menu cannot be deactivated while it still has active child menus.',
        ],
      },
    });
    expect(tx.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('allows deactivation when there are no active children', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ count: 0 }] });
    const tx = lockOnlyTx({
      execute,
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: null }]),
        ),
      update: vi.fn(() => chain([menuRow({ id: 5, isActive: false })])),
    });
    const { service } = makeService(tx);

    await expect(
      service.update(5, { is_active: false }, actor),
    ).resolves.toMatchObject({ is_active: false });
  });

  it('maps unique conflicts and rethrows other update failures', async () => {
    const uniqueTx = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: null }]),
        ),
      update: vi.fn(() => {
        throw { code: '23505' };
      }),
    });
    await expect(
      makeService(uniqueTx).service.update(5, { code: 'dup' }, actor),
    ).rejects.toMatchObject({
      status: 409,
      errors: { code: ['Menu code is already in use.'] },
    });

    const otherTx = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: null }]),
        ),
      update: vi.fn(() => {
        throw new Error('database offline');
      }),
    });
    await expect(
      makeService(otherTx).service.update(5, { name: 'X' }, actor),
    ).rejects.toThrow('database offline');
  });

  it('throws 404 when the update returns no row despite the locked lookup', async () => {
    const tx = lockOnlyTx({
      select: vi
        .fn()
        .mockReturnValueOnce(
          chain([{ menu: menuRow({ id: 5 }), permissionCode: null }]),
        ),
      update: vi.fn(() => chain([])),
    });
    await expect(
      makeService(tx).service.update(5, { name: 'X' }, actor),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});

describe('MenusService delete operations', () => {
  it('deletes a menu subtree, locks rows, and audits deleted ids', async () => {
    const tx = lockOnlyTx({
      execute: vi
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: 5 }, { id: 6 }] }),
      select: vi
        .fn()
        .mockReturnValueOnce(chain([{ id: 5 }]))
        .mockReturnValueOnce(chain([{ id: 5 }, { id: 6 }])),
      delete: vi.fn(() => chain([{ id: 5 }, { id: 6 }])),
    });
    const { service, audit } = makeService(tx);

    await service.remove(5, actor);

    expect(tx.delete).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith({
      actorUserId: 1,
      action: 'menu.delete',
      entityType: 'menu',
      entityId: 5,
      after: { deleted_ids: [5, 6] },
    });
  });

  it('returns 404 when deleting a missing menu', async () => {
    const tx = lockOnlyTx({
      select: vi.fn().mockReturnValueOnce(chain([])),
    });
    const { service, audit } = makeService(tx);
    await expect(service.remove(99, actor)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(tx.delete).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('bulk deletes menu subtrees and audits only when rows were deleted', async () => {
    const tx = lockOnlyTx({
      execute: vi
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: 5 }, { id: 6 }, { id: 7 }] }),
      select: vi
        .fn()
        .mockReturnValueOnce(chain([{ id: 5 }, { id: 6 }, { id: 7 }])),
      delete: vi.fn(() => chain([{ id: 5 }, { id: 6 }, { id: 7 }])),
    });
    const { service, audit } = makeService(tx);

    await expect(service.bulkDelete({ ids: [5] }, actor)).resolves.toEqual({
      deleted: 3,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'menu.bulk_delete',
        entityId: null,
        after: { ids: [5, 6, 7] },
      }),
    );

    const emptyTx = lockOnlyTx();
    const { service: emptyService, audit: emptyAudit } = makeService(emptyTx);
    await expect(
      emptyService.bulkDelete({ ids: [99] }, actor),
    ).resolves.toEqual({ deleted: 0 });
    expect(emptyTx.delete).not.toHaveBeenCalled();
    expect(emptyAudit.record).not.toHaveBeenCalled();
  });

  it('reorders sibling menus and audits the requested items', async () => {
    const items = [
      { id: 2, sort_order: 0 },
      { id: 1, sort_order: 1 },
    ];
    const tx = lockOnlyTx({
      select: vi.fn().mockReturnValueOnce(
        chain([
          { id: 1, parentId: null },
          { id: 2, parentId: null },
        ]),
      ),
      update: vi
        .fn()
        .mockReturnValueOnce(chain([{ id: 2 }]))
        .mockReturnValueOnce(chain([{ id: 1 }])),
    });
    const { service, audit } = makeService(tx);

    await service.reorder({ items }, actor);

    expect(tx.update).toHaveBeenCalledTimes(2);
    expect(tx.update).toHaveBeenNthCalledWith(1, expect.anything());
    expect(audit.record).toHaveBeenCalledWith({
      actorUserId: 1,
      action: 'menu.reorder',
      entityType: 'menu',
      entityId: null,
      after: { items },
    });
  });

  it('rejects reorder when rows are missing or span different parents', async () => {
    const missingTx = lockOnlyTx({
      select: vi.fn().mockReturnValueOnce(chain([{ id: 1, parentId: null }])),
    });
    await expect(
      makeService(missingTx).service.reorder(
        {
          items: [
            { id: 1, sort_order: 0 },
            { id: 2, sort_order: 1 },
          ],
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const mixedTx = lockOnlyTx({
      select: vi.fn().mockReturnValueOnce(
        chain([
          { id: 1, parentId: null },
          { id: 2, parentId: 9 },
        ]),
      ),
    });
    await expect(
      makeService(mixedTx).service.reorder(
        {
          items: [
            { id: 1, sort_order: 0 },
            { id: 2, sort_order: 1 },
          ],
        },
        actor,
      ),
    ).rejects.toMatchObject({
      status: 422,
      errors: { items: ['All items must share the same parent.'] },
    });
  });

  it('throws 404 when a locked reorder row disappears before update', async () => {
    const tx = lockOnlyTx({
      select: vi.fn().mockReturnValueOnce(chain([{ id: 1, parentId: null }])),
      update: vi.fn(() => chain([])),
    });
    await expect(
      makeService(tx).service.reorder(
        { items: [{ id: 1, sort_order: 0 }] },
        actor,
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});
