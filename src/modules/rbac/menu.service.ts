import { Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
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

interface MenuWithPermission extends MenuRow {
  permissionCode: string | null;
}

@Injectable()
export class MenuService {
  constructor(
    private readonly database: DatabaseService,
    private readonly permissionService: PermissionService,
  ) {}

  private toNode(row: MenuWithPermission, children: MenuNode[]): MenuNode {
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

  private buildTree(rows: MenuWithPermission[]): MenuNode[] {
    const byId = new Map<number, MenuNode>();
    const childrenOf = new Map<number | null, MenuWithPermission[]>();

    for (const row of rows) {
      byId.set(row.id, this.toNode(row, []));
    }
    for (const row of rows) {
      const list = childrenOf.get(row.parentId) ?? [];
      list.push(row);
      childrenOf.set(row.parentId, list);
    }

    const attach = (row: MenuWithPermission): MenuNode => {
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

  private async loadAllMenus(): Promise<MenuWithPermission[]> {
    const rows = await this.database.db
      .select({
        menu: menus,
        permissionCode: permissions.code,
      })
      .from(menus)
      .leftJoin(permissions, eq(permissions.id, menus.permissionId));
    return rows.map((r) => ({ ...r.menu, permissionCode: r.permissionCode }));
  }

  async treeForUser(userId: number): Promise<MenuNode[]> {
    const { permissionIds } = await this.permissionService.getEffective(userId);
    const allowedIds = new Set(permissionIds);
    const all = await this.loadAllMenus();
    const byId = new Map(all.map((row) => [row.id, row]));

    const included = new Set<number>();
    for (const row of all) {
      if (!row.isActive) continue;
      if (row.permissionId !== null && !allowedIds.has(row.permissionId)) continue;
      // every ancestor must be active
      let cursor = row.parentId;
      let valid = true;
      while (cursor !== null) {
        const parent = byId.get(cursor);
        if (!parent || !parent.isActive) {
          valid = false;
          break;
        }
        cursor = parent.parentId;
      }
      if (!valid) continue;
      included.add(row.id);
      // include ancestors as groups even if they lack permission
      cursor = row.parentId;
      while (cursor !== null) {
        included.add(cursor);
        cursor = byId.get(cursor)?.parentId ?? null;
      }
    }

    const visible = all.filter((row) => included.has(row.id));
    const tree = this.buildTree(visible);
    return tree
      .map((node) => this.prune(node))
      .filter((node): node is MenuNode => node !== null);
  }

  async treeForAdmin(includeInactive: boolean): Promise<MenuNode[]> {
    const all = await this.loadAllMenus();
    const visible = includeInactive ? all : all.filter((row) => row.isActive);
    // when filtering inactive, drop subtrees of inactive parents
    const byId = new Map(all.map((row) => [row.id, row]));
    const filtered = visible.filter((row) => {
      let cursor = row.parentId;
      while (cursor !== null) {
        const parent = byId.get(cursor);
        if (!parent || !parent.isActive) return false;
        cursor = parent.parentId;
      }
      return true;
    });
    const tree = this.buildTree(filtered);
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
