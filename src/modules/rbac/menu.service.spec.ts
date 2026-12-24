import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import { MenuService } from './menu.service.js';
import type { PermissionService } from './permission.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of [
    'from',
    'leftJoin',
    'where',
    'limit',
    'orderBy',
    'groupBy',
  ]) {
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
    permission_id: 10,
    permission_code: 'dashboard.view',
    permission_is_active: true,
    is_active: true,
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
    permissionId: 10,
    isActive: true,
    ...overrides,
  };
}

function serviceWith(
  executeRows: unknown[],
  selectRows: unknown[] = [],
  effective: {
    permissions: string[];
    permissionIds: number[];
    isSuperAdmin: boolean;
  } = {
    permissions: ['dashboard.view'],
    permissionIds: [10],
    isSuperAdmin: false,
  },
): MenuService {
  const database = {
    db: {
      execute: vi.fn().mockResolvedValue({ rows: executeRows }),
      select: vi.fn(() => chain(selectRows)),
    },
  } as unknown as DatabaseService;
  const permissionService = {
    getEffective: vi.fn().mockResolvedValue(effective),
  } as unknown as PermissionService;
  return new MenuService(database, permissionService);
}

describe('MenuService', () => {
  it('builds the user tree from active menus and prunes empty or disallowed groups', async () => {
    const service = serviceWith([
      row({ id: 1, code: 'parent' }),
      row({
        id: 2,
        code: 'child',
        name: 'Child',
        parent_id: 1,
        url: '/child',
        permission_id: 10,
        permission_code: 'dashboard.view',
        sort_order: 1,
      }),
      row({
        id: 3,
        code: 'forbidden-leaf',
        name: 'Forbidden',
        parent_id: 1,
        url: '/forbidden',
        permission_id: 99,
        permission_code: 'secret.view',
        sort_order: 2,
      }),
      row({
        id: 4,
        code: 'empty',
        name: 'Empty',
        sort_order: 2,
      }),
    ]);

    const tree = await service.treeForUser(1);
    const flat = JSON.stringify(tree);

    expect(flat).toContain('parent');
    expect(flat).toContain('child');
    expect(flat).not.toContain('forbidden-leaf');
    expect(flat).not.toContain('empty');
    expect(tree[0]?.children[0]?.code).toBe('child');
  });

  it('keeps an ancestor container when only its child is allowed', async () => {
    const service = serviceWith([
      row({
        id: 1,
        code: 'parent',
        permission_id: 99,
        permission_code: 'admin.only',
      }),
      row({
        id: 2,
        code: 'child',
        name: 'Child',
        parent_id: 1,
        url: '/child',
        permission_id: 10,
        permission_code: 'dashboard.view',
        sort_order: 1,
      }),
    ]);

    const tree = await service.treeForUser(1);
    const flat = JSON.stringify(tree);

    expect(flat).toContain('parent');
    expect(flat).toContain('child');
  });

  it('prunes empty groups for super-admin user navigation too', async () => {
    const service = serviceWith(
      [
        row({ id: 1, code: 'empty-group', name: 'Empty Group', url: null }),
        row({ id: 2, code: 'home', name: 'Home', url: '/home', sort_order: 2 }),
      ],
      [],
      { permissions: [], permissionIds: [], isSuperAdmin: true },
    );

    const tree = await service.treeForUser(1);

    expect(tree.map((node) => node.code)).toEqual(['home']);
  });

  it('hides menus whose permission is inactive even for super-admin users', async () => {
    const service = serviceWith(
      [
        row({
          id: 1,
          code: 'disabled-feature',
          url: '/disabled',
          permission_is_active: false,
        }),
        row({
          id: 2,
          code: 'home',
          url: '/home',
          sort_order: 2,
          permission_is_active: true,
        }),
      ],
      [],
      { permissions: [], permissionIds: [], isSuperAdmin: true },
    );

    const tree = await service.treeForUser(1);

    expect(tree.map((node) => node.code)).toEqual(['home']);
  });

  it('reuses effective permissions supplied by the caller', async () => {
    const database = {
      db: {
        execute: vi.fn().mockResolvedValue({
          rows: [row({ id: 1, code: 'home', url: '/home' })],
        }),
        select: vi.fn(() => chain([])),
      },
    } as unknown as DatabaseService;
    const getEffective = vi.fn();
    const service = new MenuService(database, {
      getEffective,
    } as unknown as PermissionService);

    const tree = await service.treeForUser(1, {
      permissions: ['dashboard.view'],
      permissionIds: [10],
      isSuperAdmin: false,
    });

    expect(tree.map((node) => node.code)).toEqual(['home']);
    expect(getEffective).not.toHaveBeenCalled();
  });

  it('keeps empty group containers in admin tree (include_inactive=false)', async () => {
    const service = serviceWith([
      row({ id: 1, code: 'empty-group', name: 'Empty Group', url: null }),
      row({
        id: 2,
        code: 'child',
        name: 'Child',
        url: '/child',
        sort_order: 2,
      }),
    ]);

    const tree = await service.treeForAdmin(false);

    expect(tree.map((node) => node.code)).toEqual(['empty-group', 'child']);
  });

  it('loads all menus including inactive ones for admin include_inactive=true', async () => {
    const service = serviceWith(
      [],
      [
        {
          menu: menuRow({ id: 1, code: 'parent' }),
          permissionCode: null,
          permissionIsActive: null,
        },
        {
          menu: menuRow({
            id: 2,
            code: 'inactive',
            url: '/inactive',
            isActive: false,
            sortOrder: 2,
          }),
          permissionCode: null,
          permissionIsActive: null,
        },
      ],
    );

    const tree = await service.treeForAdmin(true);

    expect(JSON.stringify(tree)).toContain('inactive');
    expect(JSON.stringify(tree)).toContain('parent');
  });

  it('terminates cleanly without recursing infinitely when rows contain a cycle', async () => {
    const service = serviceWith(
      [],
      [
        {
          menu: menuRow({ id: 1, code: 'root', parentId: null, url: null }),
          permissionCode: null,
          permissionIsActive: null,
        },
        {
          menu: menuRow({ id: 2, code: 'child', parentId: 1, url: null }),
          permissionCode: null,
          permissionIsActive: null,
        },
        {
          menu: menuRow({ id: 3, code: 'cycle-a', parentId: 4, url: '/a' }),
          permissionCode: null,
          permissionIsActive: null,
        },
        {
          menu: menuRow({ id: 4, code: 'cycle-b', parentId: 3, url: '/b' }),
          permissionCode: null,
          permissionIsActive: null,
        },
        {
          // Duplicate row pointing back to root simulates corrupted cyclic link
          menu: menuRow({ id: 1, code: 'root', parentId: 2, url: null }),
          permissionCode: null,
          permissionIsActive: null,
        },
      ],
    );

    const tree = await service.treeForAdmin(true);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.code).toBe('root');
    expect(tree[0]?.children[0]?.code).toBe('child');
    expect(tree[0]?.children[0]?.children).toEqual([]);
  });
});
