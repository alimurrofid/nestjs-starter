import { Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service.js';
import { menus, permissions, type MenuRow } from '../../database/schema/index.js';
import { PermissionService } from './permission.service.js';

export interface MenuNode {
  id: number;
  code: string;
  name: string;
  url: string | null;
  icon: string | null;
  parent_id: number | null;
  sort_order: number;
  permission_id: number | null;
  permission_code: string | null;
  is_active: boolean;
  children: MenuNode[];
}

interface MenuTreeRow {
  id: number;
  code: string;
  name: string;
  url: string | null;
  icon: string | null;
  parentId: number | null;
  sortOrder: number;
  permissionId: number | null;
  permissionCode: string | null;
  isActive: boolean;
}

interface RawMenuTreeRow extends Record<string, unknown> {
  id: number | string;
  code: string;
  name: string;
  url: string | null;
  icon: string | null;
  parent_id: number | string | null;
  sort_order: number;
  permission_id: number | string | null;
  permission_code: string | null;
  is_active: boolean;
}

interface RawUserMenuAccessRow extends Record<string, unknown> {
  menu_id: number | string;
  menu_code: string;
  menu_name: string;
  url: string | null;
  icon: string | null;
  parent_id: number | string | null;
  sort_order: number;
  permission_id: number | string | null;
  permission_code: string | null;
  is_allowed: boolean;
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
    permissionId: row.permission_id === null ? null : Number(row.permission_id),
    permissionCode: row.permission_code,
    isActive: row.is_active,
  };
}

function fromMenuRow(row: MenuRow, permissionCode: string | null): MenuTreeRow {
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
    isActive: row.isActive,
  };
}

@Injectable()
export class MenuService {
  constructor(
    private readonly database: DatabaseService,
    private readonly permissionService: PermissionService,
  ) {}

  private toNode(row: MenuTreeRow, children: MenuNode[]): MenuNode {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      url: row.url,
      icon: row.icon,
      parent_id: row.parentId,
      sort_order: row.sortOrder,
      permission_id: row.permissionId,
      permission_code: row.permissionCode,
      is_active: row.isActive,
      children,
    };
  }

  private buildTree(rows: MenuTreeRow[]): MenuNode[] {
    const byId = new Map<number, MenuNode>();
    const childrenOf = new Map<number | null, MenuTreeRow[]>();

    for (const row of rows) {
      byId.set(row.id, this.toNode(row, []));
    }
    for (const row of rows) {
      const list = childrenOf.get(row.parentId) ?? [];
      list.push(row);
      childrenOf.set(row.parentId, list);
    }

    const attach = (row: MenuTreeRow): MenuNode => {
      const node = byId.get(row.id)!;
      const kids = (childrenOf.get(row.id) ?? [])
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
      node.children = kids.map(attach);
      return node;
    };

    const roots = (childrenOf.get(null) ?? [])
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    return roots.map(attach);
  }

  private prune(node: MenuNode): MenuNode | null {
    node.children = node.children
      .map((child) => this.prune(child))
      .filter((child): child is MenuNode => child !== null);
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
      })
      .from(menus)
      .leftJoin(permissions, eq(permissions.id, menus.permissionId));
    return rows.map((r) => fromMenuRow(r.menu, r.permissionCode));
  }

  private async loadActiveMenus(): Promise<MenuTreeRow[]> {
    const result = await this.database.db.execute<RawMenuTreeRow>(sql`
      with recursive active_tree as (
        select m.*
        from m_menus m
        where m.is_active and m.parent_id is null
        union all
        select m.*
        from m_menus m
        join active_tree t on m.parent_id = t.id
        where m.is_active
      )
      select m.*, p.code as permission_code
      from active_tree m
      left join m_permissions p on p.id = m.permission_id
      order by m.sort_order, m.id
    `);
    return result.rows.map(toMenuTreeRow);
  }

  private async loadUserMenuAccessRows(
    userId: number,
  ): Promise<{ rows: MenuTreeRow[]; allowedIds: Set<number> }> {
    const result = await this.database.db.execute<RawUserMenuAccessRow>(sql`
      select
        menu_id,
        menu_code,
        menu_name,
        url,
        icon,
        parent_id,
        sort_order,
        permission_id,
        permission_code,
        is_allowed
      from v_user_menu_access
      where user_id = ${userId}
      order by sort_order, menu_id
    `);

    const allowedIds = new Set<number>();
    const rows = result.rows.map((row) => {
      const id = Number(row.menu_id);
      if (row.is_allowed) allowedIds.add(id);
      return {
        id,
        code: row.menu_code,
        name: row.menu_name,
        url: row.url,
        icon: row.icon,
        parentId: row.parent_id === null ? null : Number(row.parent_id),
        sortOrder: row.sort_order,
        permissionId: row.permission_id === null ? null : Number(row.permission_id),
        permissionCode: row.permission_code,
        isActive: true,
      };
    });

    return { rows, allowedIds };
  }

  private pruneForAccess(node: MenuNode, allowedIds: Set<number>): MenuNode | null {
    node.children = node.children
      .map((child) => this.pruneForAccess(child, allowedIds))
      .filter((child): child is MenuNode => child !== null);

    if (!allowedIds.has(node.id) && node.children.length === 0) {
      return null;
    }
    if (node.url === null && node.children.length === 0) {
      return null;
    }
    return node;
  }

  async treeForUser(userId: number): Promise<MenuNode[]> {
    const effective = await this.permissionService.getEffective(userId);
    if (effective.isSuperAdmin) {
      return this.treeForAdmin(false);
    }

    const { rows, allowedIds } = await this.loadUserMenuAccessRows(userId);
    const tree = this.buildTree(rows);
    return tree
      .map((node) => this.pruneForAccess(node, allowedIds))
      .filter((node): node is MenuNode => node !== null);
  }

  async treeForAdmin(includeInactive: boolean): Promise<MenuNode[]> {
    const rows = includeInactive
      ? await this.loadAllMenus()
      : await this.loadActiveMenus();
    const tree = this.buildTree(rows);
    return tree
      .map((node) => this.prune(node))
      .filter((node): node is MenuNode => node !== null);
  }

  async findByIds(ids: number[]): Promise<MenuRow[]> {
    if (ids.length === 0) return [];
    return this.database.db.select().from(menus).where(inArray(menus.id, ids));
  }

  async findByCode(code: string): Promise<MenuRow | undefined> {
    const [row] = await this.database.db
      .select()
      .from(menus)
      .where(eq(menus.code, code))
      .limit(1);
    return row;
  }
}
