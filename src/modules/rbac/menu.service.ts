import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service.js';
import {
  menus,
  permissions,
  type MenuRow,
} from '../../database/schema/index.js';
import {
  toMenuNode,
  type MenuNode,
  type MenuTreeRow,
} from '../menus/menus.mapper.js';
import {
  type EffectivePermissions,
  PermissionService,
} from './permission.service.js';

export type { MenuNode } from '../menus/menus.mapper.js';

interface RawMenuTreeRow extends Record<string, unknown> {
  id: number | string;
  code: string;
  name: string;
  url: string | null;
  icon: string | null;
  parent_id: number | string | null;
  sort_order: number;
  permission_id: number | string;
  permission_code: string | null;
  permission_is_active?: boolean | null;
  is_active: boolean;
}

function toMenuTreeRow(row: RawMenuTreeRow): MenuTreeRow {
  return {
    id: Number(row.id),
    code: row.code,
    name: row.name,
    url: row.url,
    icon: row.icon,
    parentId: row.parent_id === null ? null : Number(row.parent_id),
    sortOrder: row.sort_order,
    permissionId: Number(row.permission_id),
    permissionCode: row.permission_code,
    permissionIsActive: row.permission_is_active ?? true,
    isActive: row.is_active,
  };
}

function fromMenuRow(
  row: MenuRow,
  permissionCode: string | null,
  permissionIsActive: boolean | null,
): MenuTreeRow {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    url: row.url,
    icon: row.icon,
    parentId: row.parentId,
    sortOrder: row.sortOrder,
    permissionId: row.permissionId,
    permissionCode,
    permissionIsActive: permissionIsActive ?? true,
    isActive: row.isActive,
  };
}

@Injectable()
export class MenuService {
  constructor(
    private readonly database: DatabaseService,
    private readonly permissionService: PermissionService,
  ) {}

  private buildTree(rows: MenuTreeRow[]): MenuNode[] {
    const byId = new Map<number, MenuNode>();
    const childrenOf = new Map<number | null, MenuTreeRow[]>();

    for (const row of rows) {
      byId.set(row.id, toMenuNode(row, row.permissionCode));
    }
    for (const row of rows) {
      const list = childrenOf.get(row.parentId) ?? [];
      list.push(row);
      childrenOf.set(row.parentId, list);
    }

    const visited = new Set<number>();
    const attach = (row: MenuTreeRow): MenuNode | null => {
      if (visited.has(row.id)) return null;
      visited.add(row.id);
      const node = byId.get(row.id)!;
      const kids = (childrenOf.get(row.id) ?? [])
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
      node.children = kids
        .map(attach)
        .filter((child): child is MenuNode => child !== null);
      return node;
    };

    const roots = (childrenOf.get(null) ?? [])
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    return roots.map(attach).filter((node): node is MenuNode => node !== null);
  }

  private pruneEmptyGroups(node: MenuNode): MenuNode | null {
    node.children = node.children
      .map((child) => this.pruneEmptyGroups(child))
      .filter((child): child is MenuNode => child !== null);
    if (node.url === null && node.children.length === 0) {
      return null;
    }
    return node;
  }

  private pruneForAccess(
    node: MenuNode,
    allowedIds: Set<number>,
  ): MenuNode | null {
    node.children = node.children
      .map((child) => this.pruneForAccess(child, allowedIds))
      .filter((child): child is MenuNode => child !== null);

    if (!allowedIds.has(node.m_menus_id) && node.children.length === 0) {
      return null;
    }
    if (node.url === null && node.children.length === 0) {
      return null;
    }
    return node;
  }

  private async loadAllMenus(): Promise<MenuTreeRow[]> {
    const rows = await this.database.db
      .select({
        menu: menus,
        permissionCode: permissions.code,
        permissionIsActive: permissions.isActive,
      })
      .from(menus)
      .leftJoin(permissions, eq(permissions.id, menus.permissionId));
    return rows.map((r) =>
      fromMenuRow(r.menu, r.permissionCode, r.permissionIsActive),
    );
  }

  private async loadActiveMenus(): Promise<MenuTreeRow[]> {
    const result = await this.database.db.execute<RawMenuTreeRow>(sql`
      with recursive active_tree as (
        select
          m.m_menus_id,
          m.code,
          m.name,
          m.url,
          m.icon,
          m.parent_id,
          m.sort_order,
          m.permission_id,
          m.is_active
        from m_menus m
        where m.is_active and m.parent_id is null
        union all
        select
          m.m_menus_id,
          m.code,
          m.name,
          m.url,
          m.icon,
          m.parent_id,
          m.sort_order,
          m.permission_id,
          m.is_active
        from m_menus m
        join active_tree t on m.parent_id = t.m_menus_id
        where m.is_active
      ) cycle m_menus_id set is_cycle using path
      select
        m.m_menus_id as id,
        m.code,
        m.name,
        m.url,
        m.icon,
        m.parent_id,
        m.sort_order,
        m.permission_id,
        m.is_active,
        p.code as permission_code,
        p.is_active as permission_is_active
      from active_tree m
      left join m_permissions p on p.m_permissions_id = m.permission_id
      where not m.is_cycle
      order by m.sort_order, m.m_menus_id
    `);
    return result.rows.map(toMenuTreeRow);
  }

  async treeForUser(
    userId: number,
    effectiveOverride?: EffectivePermissions,
  ): Promise<MenuNode[]> {
    const [effective, rows] = await Promise.all([
      effectiveOverride
        ? Promise.resolve(effectiveOverride)
        : this.permissionService.getEffective(userId),
      this.loadActiveMenus(),
    ]);
    // Deactivating a permission hides its menu for every user, including
    // super-admin users. Admin management still uses treeForAdmin().
    const visibleRows = rows.filter((row) => row.permissionIsActive);
    const tree = this.buildTree(visibleRows);

    if (effective.isSuperAdmin) {
      return tree
        .map((node) => this.pruneEmptyGroups(node))
        .filter((node): node is MenuNode => node !== null);
    }

    const allowedPermissionIds = new Set(effective.permissionIds);
    const allowedMenuIds = new Set<number>();
    for (const row of visibleRows) {
      if (allowedPermissionIds.has(row.permissionId)) {
        allowedMenuIds.add(row.id);
      }
    }

    return tree
      .map((node) => this.pruneForAccess(node, allowedMenuIds))
      .filter((node): node is MenuNode => node !== null);
  }

  /**
   * Returns the full management tree for `/menus/tree` without pruning empty
   * group containers (`url: null`), so admins can always view, edit, and attach
   * children to newly created folders.
   */
  async treeForAdmin(includeInactive: boolean): Promise<MenuNode[]> {
    const rows = includeInactive
      ? await this.loadAllMenus()
      : await this.loadActiveMenus();
    return this.buildTree(rows);
  }
}
