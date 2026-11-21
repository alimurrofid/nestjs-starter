import { Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import { DatabaseService, type Database } from '../../database/database.service.js';
import { menus, permissions, type MenuRow } from '../../database/schema/index.js';
import { isUniqueViolation } from '../../common/errors/pg-error.js';
import { BusinessException } from '../../common/errors/business.exception.js';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { AuditService } from '../audit/audit.service.js';
import { MenuService, type MenuNode } from '../rbac/menu.service.js';
import type {
  BulkDeleteDto,
  CreateMenuDto,
  ReorderMenusDto,
  UpdateMenuDto,
} from './menus.dto.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

function notFound(): BusinessException {
  return new BusinessException({
    status: 404,
    code: 'NOT_FOUND',
    message: 'Menu tidak ditemukan.',
  });
}

function conflict(message: string, field?: string): BusinessException {
  return new BusinessException({
    status: 409,
    code: 'CONFLICT',
    message,
    ...(field ? { errors: { [field]: [message] } } : {}),
  });
}

function validation(field: string, message: string): BusinessException {
  return new BusinessException({
    status: 422,
    code: 'VALIDATION_ERROR',
    message: 'Validasi gagal.',
    errors: { [field]: [message] },
  });
}

@Injectable()
export class MenusService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly menuService: MenuService,
  ) {}

  private toNode(row: MenuRow, permissionCode: string | null): MenuNode {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      url: row.url,
      icon: row.icon,
      parent_id: row.parentId,
      sort_order: row.sortOrder,
      permission_id: row.permissionId,
      permission_code: permissionCode,
      is_active: row.isActive,
      children: [],
    };
  }

  private async findRowWithPermission(
    id: number,
  ): Promise<{ row: MenuRow; permissionCode: string | null }> {
    const [result] = await this.database.db
      .select({
        menu: menus,
        permissionCode: permissions.code,
      })
      .from(menus)
      .leftJoin(permissions, eq(permissions.id, menus.permissionId))
      .where(eq(menus.id, id))
      .limit(1);
    if (!result) throw notFound();
    return { row: result.menu, permissionCode: result.permissionCode };
  }

  private async findRow(id: number): Promise<MenuRow> {
    const [row] = await this.database.db
      .select()
      .from(menus)
      .where(eq(menus.id, id))
      .limit(1);
    if (!row) throw notFound();
    return row;
  }

  async tree(includeInactive: boolean): Promise<MenuNode[]> {
    return this.menuService.treeForAdmin(includeInactive);
  }

  private async assertParentValid(parentId: number | null | undefined, selfId?: number) {
    if (parentId === undefined || parentId === null) return;
    if (selfId !== undefined && parentId === selfId) {
      throw validation('parent_id', 'Menu tidak boleh menjadi parent dirinya sendiri.');
    }
    const [parent] = await this.database.db
      .select()
      .from(menus)
      .where(eq(menus.id, parentId))
      .limit(1);
    if (!parent) {
      throw validation('parent_id', 'Parent menu tidak ditemukan.');
    }
    if (!parent.isActive) {
      throw validation('parent_id', 'Parent menu tidak aktif.');
    }
    if (selfId !== undefined) {
      // walk ancestors of parent; if we meet selfId -> cycle
      let cursor: number | null = parent.parentId;
      const seen = new Set<number>();
      while (cursor !== null) {
        if (cursor === selfId) {
          throw validation('parent_id', 'Parent tidak boleh merupakan descendant menu ini.');
        }
        if (seen.has(cursor)) break;
        seen.add(cursor);
        const [ancestor] = await this.database.db
          .select({ parentId: menus.parentId })
          .from(menus)
          .where(eq(menus.id, cursor))
          .limit(1);
        cursor = ancestor?.parentId ?? null;
      }
    }
  }

  private async assertPermissionValid(
    permissionId: number | null | undefined,
  ): Promise<string | null> {
    if (permissionId === undefined || permissionId === null) return null;
    const [perm] = await this.database.db
      .select({ id: permissions.id, code: permissions.code, isActive: permissions.isActive })
      .from(permissions)
      .where(eq(permissions.id, permissionId))
      .limit(1);
    if (!perm) {
      throw validation('permission_id', 'Permission tidak ditemukan.');
    }
    if (!perm.isActive) {
      throw validation('permission_id', 'Permission tidak aktif.');
    }
    return perm.code;
  }

  private async nextSortOrder(parentId: number | null): Promise<number> {
    const [row] = await this.database.db
      .select({ max: sql<number>`coalesce(max(${menus.sortOrder}), -1)::int` })
      .from(menus)
      .where(parentId === null ? sql`${menus.parentId} is null` : eq(menus.parentId, parentId));
    return (row?.max ?? -1) + 1;
  }

  async create(dto: CreateMenuDto, actor: AuthenticatedUser): Promise<MenuNode> {
    await this.assertParentValid(dto.parent_id ?? null);
    const permissionCode = await this.assertPermissionValid(dto.permission_id ?? null);
    const parentId = dto.parent_id ?? null;
    const sortOrder = dto.sort_order ?? (await this.nextSortOrder(parentId));
    try {
      const [row] = await this.database.db
        .insert(menus)
        .values({
          code: dto.code,
          name: dto.name,
          url: dto.url || null,
          icon: dto.icon || null,
          parentId,
          permissionId: dto.permission_id ?? null,
          sortOrder,
          isActive: dto.is_active ?? true,
          createdBy: actor.id,
          updatedBy: actor.id,
        })
        .returning();
      await this.audit.record({
        actorUserId: actor.id,
        action: 'menu.create',
        entityType: 'menu',
        entityId: row.id,
        after: { code: row.code },
      });
      return this.toNode(row, permissionCode);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('Code menu sudah digunakan.', 'code');
      }
      throw error;
    }
  }

  async update(id: number, dto: UpdateMenuDto, actor: AuthenticatedUser): Promise<MenuNode> {
    const { row: current, permissionCode: currentPermissionCode } =
      await this.findRowWithPermission(id);
    const hasUpdate =
      dto.code !== undefined ||
      dto.name !== undefined ||
      dto.url !== undefined ||
      dto.icon !== undefined ||
      dto.parent_id !== undefined ||
      dto.permission_id !== undefined ||
      dto.sort_order !== undefined ||
      dto.is_active !== undefined;
    if (!hasUpdate) {
      throw validation('body', 'Minimal satu field harus diisi.');
    }
    if (dto.parent_id !== undefined) {
      await this.assertParentValid(dto.parent_id, id);
    }
    let permissionCode = currentPermissionCode;
    if (dto.permission_id !== undefined) {
      permissionCode = await this.assertPermissionValid(dto.permission_id);
    }

    const updates: Partial<typeof menus.$inferInsert> = { updatedBy: actor.id };
    if (dto.code !== undefined) updates.code = dto.code;
    if (dto.name !== undefined) updates.name = dto.name;
    if (dto.url !== undefined) updates.url = dto.url || null;
    if (dto.icon !== undefined) updates.icon = dto.icon || null;
    if (dto.parent_id !== undefined) updates.parentId = dto.parent_id;
    if (dto.permission_id !== undefined) updates.permissionId = dto.permission_id;
    if (dto.sort_order !== undefined) updates.sortOrder = dto.sort_order;
    if (dto.is_active !== undefined) updates.isActive = dto.is_active;

    let row: typeof menus.$inferSelect | undefined;
    try {
      [row] = await this.database.db
        .update(menus)
        .set(updates)
        .where(eq(menus.id, id))
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('Code menu sudah digunakan.', 'code');
      }
      throw error;
    }
    if (!row) throw notFound();
    await this.audit.record({
      actorUserId: actor.id,
      action: 'menu.update',
      entityType: 'menu',
      entityId: id,
      before: { code: current.code },
      after: toPlain(row),
    });
    return this.toNode(row, permissionCode);
  }

  private async subtreeIds(
    rootIds: number[],
    executor: Transaction,
  ): Promise<number[]> {
    if (rootIds.length === 0) return [];
    const idList = sql.join(
      rootIds.map((id) => sql`${id}`),
      sql`, `,
    );
    const result = await executor.execute<{ id: number }>(sql`
      with recursive tree as (
        select id from m_menus where id in (${idList})
        union all
        select m.id from m_menus m join tree t on m.parent_id = t.id
      )
      select id from tree
    `);
    return result.rows.map((row) => Number(row.id));
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    await this.findRow(id);
    const ids = await this.database.db.transaction(async (tx) => {
      const subtree = await this.subtreeIds([id], tx);
      await tx.delete(menus).where(inArray(menus.id, subtree));
      return subtree;
    });
    await this.audit.record({
      actorUserId: actor.id,
      action: 'menu.delete',
      entityType: 'menu',
      entityId: id,
      after: { deleted_ids: ids },
    });
  }

  async bulkDelete(dto: BulkDeleteDto, actor: AuthenticatedUser) {
    const deleted = await this.database.db.transaction(async (tx) => {
      const subtree = await this.subtreeIds(dto.ids, tx);
      if (subtree.length === 0) return [];
      return tx
        .delete(menus)
        .where(inArray(menus.id, subtree))
        .returning({ id: menus.id });
    });
    if (deleted.length > 0) {
      await this.audit.record({
        actorUserId: actor.id,
        action: 'menu.bulk_delete',
        entityType: 'menu',
        entityId: null,
        after: { ids: deleted.map((row) => row.id) },
      });
    }
    return { deleted: deleted.length };
  }

  async reorder(dto: ReorderMenusDto, actor: AuthenticatedUser): Promise<void> {
    const ids = dto.items.map((item) => item.id);
    const rows = await this.database.db
      .select({ id: menus.id, parentId: menus.parentId })
      .from(menus)
      .where(inArray(menus.id, ids));
    if (rows.length !== ids.length) {
      throw notFound();
    }
    const parents = new Set(rows.map((row) => row.parentId));
    if (parents.size > 1) {
      throw validation('items', 'Semua item harus berada dalam parent yang sama.');
    }
    await this.database.db.transaction(async (tx) => {
      for (const item of dto.items) {
        await tx
          .update(menus)
          .set({ sortOrder: item.sort_order, updatedBy: actor.id })
          .where(eq(menus.id, item.id));
      }
    });
    await this.audit.record({
      actorUserId: actor.id,
      action: 'menu.reorder',
      entityType: 'menu',
      entityId: null,
      after: { items: dto.items },
    });
  }
}

function toPlain(row: MenuRow): Record<string, unknown> {
  return {
    code: row.code,
    name: row.name,
    url: row.url,
    icon: row.icon,
    parent_id: row.parentId,
    permission_id: row.permissionId,
    sort_order: row.sortOrder,
    is_active: row.isActive,
  };
}
