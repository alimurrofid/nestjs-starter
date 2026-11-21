import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import { MenuService } from './menu.service.js';
import type { PermissionService } from './permission.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of ['from', 'leftJoin', 'where', 'limit', 'orderBy', 'groupBy']) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    code: 'parent',
    name: 'Parent',
    url: null,
    icon: null,
    parent_id: null,
    sort_order: 1,
    permission_id: null,
    permission_code: null,
    is_active: true,
    ...overrides,
  };
}

function accessRow(overrides: Record<string, unknown> = {}) {
  return {
    menu_id: 1,
    menu_code: 'parent',
    menu_name: 'Parent',
    url: null,
    icon: null,
    parent_id: null,
    sort_order: 1,
    permission_id: null,
    permission_code: null,
    is_allowed: true,
    ...overrides,
  };
}

function menuRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    code: 'parent',
    name: 'Parent',
    url: null,
    icon: null,
    parentId: null,
    sortOrder: 1,
    permissionId: null,
    isActive: true,
    ...overrides,
  };
}

function serviceWith(
  executeRows: unknown[],
  selectRows: unknown[] = [],
): MenuService {
  const database = {
    db: {
      execute: vi.fn().mockResolvedValue({ rows: executeRows }),
      select: vi.fn(() => chain(selectRows)),
    },
  } as unknown as DatabaseService;
  const permissionService = {
    getEffective: vi.fn().mockResolvedValue({
      permissions: ['dashboard.view'],
      permissionIds: [10],
      isSuperAdmin: false,
    }),
  } as unknown as PermissionService;
  return new MenuService(database, permissionService);
}

describe('MenuService', () => {
  it('builds the user tree from the access view and prunes empty groups', async () => {
    const service = serviceWith([
      accessRow({ menu_id: 1, menu_code: 'parent' }),
      accessRow({
        menu_id: 2,
        menu_code: 'child',
        menu_name: 'Child',
        parent_id: 1,
        url: '/child',
        permission_id: 10,
        permission_code: 'dashboard.view',
        sort_order: 1,
        is_allowed: true,
      }),
      accessRow({
        menu_id: 3,
        menu_code: 'empty',
        menu_name: 'Empty',
        sort_order: 2,
      }),
    ]);

    const tree = await service.treeForUser(1);
    const flat = JSON.stringify(tree);

    expect(flat).toContain('parent');
    expect(flat).toContain('child');
    expect(flat).not.toContain('empty');
    expect(tree[0]?.children[0]?.code).toBe('child');
  });

  it('keeps an ancestor container when only its child is allowed', async () => {
    const service = serviceWith([
      accessRow({ menu_id: 1, menu_code: 'parent', is_allowed: false }),
      accessRow({
        menu_id: 2,
        menu_code: 'child',
        menu_name: 'Child',
        parent_id: 1,
        url: '/child',
        permission_id: 10,
        permission_code: 'dashboard.view',
        sort_order: 1,
        is_allowed: true,
      }),
    ]);

    const tree = await service.treeForUser(1);
    const flat = JSON.stringify(tree);

    expect(flat).toContain('parent');
    expect(flat).toContain('child');
  });

  it('uses the active CTE for admin without inactive menus', async () => {
    const service = serviceWith([
      row({ id: 1, code: 'parent' }),
      row({ id: 2, code: 'child', parent_id: 1, url: '/child' }),
    ]);

    const tree = await service.treeForAdmin(false);

    expect(JSON.stringify(tree)).toContain('child');
  });

  it('loads all menus including inactive ones for admin include_inactive=true', async () => {
    const service = serviceWith(
      [],
      [
        { menu: menuRow({ id: 1, code: 'parent' }), permissionCode: null },
        {
          menu: menuRow({
            id: 2,
            code: 'inactive',
            url: '/inactive',
            isActive: false,
            sortOrder: 2,
          }),
          permissionCode: null,
        },
      ],
    );

    const tree = await service.treeForAdmin(true);

    expect(JSON.stringify(tree)).toContain('inactive');
  });
});
