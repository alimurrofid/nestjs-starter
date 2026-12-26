import { Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import {
  DatabaseService,
  type DbTransaction,
} from '../../database/database.service.js';
import {
  menus,
  permissions,
  type MenuRow,
} from '../../database/schema/index.js';
import { isUniqueViolation } from '../../common/errors/pg-error.js';
import { BusinessException } from '../../common/errors/business.exception.js';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import type { BulkDeleteDto } from '../../common/dto/bulk-delete.dto.js';
import { hasDefinedFields, trimNullable } from '../../common/utils/dto.js';
import { AuditService } from '../audit/audit.service.js';
import { MenuService } from '../rbac/menu.service.js';
import type {
  CreateMenuDto,
  ReorderMenusDto,
  UpdateMenuDto,
} from './menus.dto.js';
import { toMenuNode, type MenuNode } from './menus.mapper.js';

@Injectable()
export class MenusService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly menuService: MenuService,
  ) {}

  private async findRowWithPermission(
    id: number,
    executor: DbTransaction,
  ): Promise<{ row: MenuRow; permissionCode: string | null }> {
    const [result] = await executor
      .select({
        menu: menus,
        permissionCode: permissions.code,
      })
      .from(menus)
      .leftJoin(permissions, eq(permissions.id, menus.permissionId))
      .where(eq(menus.id, id))
      .limit(1)
      .for('update', { of: menus });
    if (!result) throw BusinessException.notFound('Menu not found.');
    return { row: result.menu, permissionCode: result.permissionCode };
  }

  private async acquireHierarchyLock(tx: DbTransaction): Promise<void> {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended('m_menus:hierarchy', 0))`,
    );
  }

  async tree(includeInactive: boolean): Promise<MenuNode[]> {
    return this.menuService.treeForAdmin(includeInactive);
  }

  private async assertParentValid(
    parentId: number | null | undefined,
    executor: DbTransaction,
    selfId?: number,
  ) {
    if (parentId === undefined || parentId === null) return;
    if (selfId !== undefined && parentId === selfId) {
      throw BusinessException.validation(
        'parent_id',
        'A menu cannot be its own parent.',
      );
    }
    const [parent] = await executor
      .select()
      .from(menus)
      .where(eq(menus.id, parentId))
      .limit(1)
      .for('share');
    if (!parent) {
      throw BusinessException.validation('parent_id', 'Parent menu not found.');
    }
    if (!parent.isActive) {
      throw BusinessException.validation(
        'parent_id',
        'Parent menu is inactive.',
      );
    }
    if (selfId !== undefined) {
      // walk ancestors of parent; if we meet selfId -> cycle
      let cursor: number | null = parent.parentId;
      const seen = new Set<number>();
      while (cursor !== null) {
        if (cursor === selfId) {
          throw BusinessException.validation(
            'parent_id',
            'Parent cannot be a descendant of this menu.',
          );
        }
        if (seen.has(cursor)) break;
        seen.add(cursor);
        const [ancestor] = await executor
          .select({ parentId: menus.parentId })
          .from(menus)
          .where(eq(menus.id, cursor))
          .limit(1);
        cursor = ancestor?.parentId ?? null;
      }
    }
  }

  private async assertPermissionValid(
    permissionId: number,
    executor: DbTransaction,
  ): Promise<string> {
    const [perm] = await executor
      .select({
        id: permissions.id,
        code: permissions.code,
        isActive: permissions.isActive,
      })
      .from(permissions)
      .where(eq(permissions.id, permissionId))
      .limit(1)
      .for('share');
    if (!perm) {
      throw BusinessException.validation(
        'permission_id',
        'Permission not found.',
      );
    }
    if (!perm.isActive) {
      throw BusinessException.validation(
        'permission_id',
        'Permission is inactive.',
      );
    }
    return perm.code;
  }

  async create(
    dto: CreateMenuDto,
    actor: AuthenticatedUser,
  ): Promise<MenuNode> {
    const parentId = dto.parent_id ?? null;
    try {
      const { row, permissionCode } = await this.database.db.transaction(
        async (tx) => {
          await this.acquireHierarchyLock(tx);
          await this.assertParentValid(parentId, tx);
          const resolvedPermissionCode = await this.assertPermissionValid(
            dto.permission_id,
            tx,
          );
          const [inserted] = await tx
            .insert(menus)
            .values({
              code: dto.code,
              name: dto.name,
              url: trimNullable(dto.url) ?? null,
              icon: trimNullable(dto.icon) ?? null,
              parentId,
              permissionId: dto.permission_id,
              sortOrder: dto.sort_order,
              isActive: dto.is_active ?? true,
              createdBy: actor.id,
              updatedBy: actor.id,
            })
            .returning();
          return { row: inserted, permissionCode: resolvedPermissionCode };
        },
      );
      await this.audit.record({
        actorUserId: actor.id,
        action: 'menu.create',
        entityType: 'menu',
        entityId: row.id,
        after: { code: row.code },
      });
      return toMenuNode(row, permissionCode);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw BusinessException.conflict(
          'Menu code is already in use.',
          'code',
        );
      }
      throw error;
    }
  }

  async update(
    id: number,
    dto: UpdateMenuDto,
    actor: AuthenticatedUser,
  ): Promise<MenuNode> {
    if (!hasDefinedFields(dto)) {
      throw BusinessException.validation(
        'body',
        'At least one field must be provided.',
      );
    }

    let result: {
      current: MenuRow;
      row: MenuRow;
      permissionCode: string | null;
    };
    try {
      result = await this.database.db.transaction(async (tx) => {
        await this.acquireHierarchyLock(tx);
        const { row: current, permissionCode: currentPermissionCode } =
          await this.findRowWithPermission(id, tx);
        if (dto.parent_id !== undefined) {
          await this.assertParentValid(dto.parent_id, tx, id);
        }
        let permissionCode = currentPermissionCode;
        if (dto.permission_id !== undefined) {
          permissionCode = await this.assertPermissionValid(
            dto.permission_id,
            tx,
          );
        }
        if (dto.is_active === false) {
          const childResult = await tx.execute<{ count: number }>(sql`
            select count(*)::int as count
            from m_menus
            where parent_id = ${id} and is_active = true
          `);
          if (Number(childResult.rows[0]?.count ?? 0) > 0) {
            throw BusinessException.conflict(
              'Menu cannot be deactivated while it still has active child menus.',
              'is_active',
            );
          }
        }

        const updates: Partial<typeof menus.$inferInsert> = {
          updatedBy: actor.id,
        };
        if (dto.code !== undefined) updates.code = dto.code;
        if (dto.name !== undefined) updates.name = dto.name;
        if (dto.url !== undefined) updates.url = trimNullable(dto.url) ?? null;
        if (dto.icon !== undefined) {
          updates.icon = trimNullable(dto.icon) ?? null;
        }
        if (dto.parent_id !== undefined) updates.parentId = dto.parent_id;
        if (dto.permission_id !== undefined) {
          updates.permissionId = dto.permission_id;
        }
        if (dto.sort_order !== undefined) updates.sortOrder = dto.sort_order;
        if (dto.is_active !== undefined) updates.isActive = dto.is_active;

        const [row] = await tx
          .update(menus)
          .set(updates)
          .where(eq(menus.id, id))
          .returning();
        if (!row) throw BusinessException.notFound('Menu not found.');
        return { current, row, permissionCode };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw BusinessException.conflict(
          'Menu code is already in use.',
          'code',
        );
      }
      throw error;
    }

    await this.audit.record({
      actorUserId: actor.id,
      action: 'menu.update',
      entityType: 'menu',
      entityId: id,
      before: { code: result.current.code },
      after: toPlain(result.row),
    });
    return toMenuNode(result.row, result.permissionCode);
  }

  private async subtreeIds(
    rootIds: number[],
    executor: DbTransaction,
  ): Promise<number[]> {
    if (rootIds.length === 0) return [];
    const idList = sql.join(
      rootIds.map((id) => sql`${id}`),
      sql`, `,
    );
    const result = await executor.execute<{ id: number }>(sql`
      with recursive tree as (
        select m_menus_id from m_menus where m_menus_id in (${idList})
        union
        select m.m_menus_id from m_menus m join tree t on m.parent_id = t.m_menus_id
      )
      select m_menus_id as id from tree
    `);
    return result.rows.map((row) => Number(row.id));
  }

  private async deleteSubtreesInTx(
    ids: number[],
    tx: DbTransaction,
  ): Promise<number[]> {
    if (ids.length === 0) return [];
    const subtree = await this.subtreeIds(ids, tx);
    if (subtree.length === 0) return [];
    await tx
      .select({ id: menus.id })
      .from(menus)
      .where(inArray(menus.id, subtree))
      .for('update');
    const deleted = await tx
      .delete(menus)
      .where(inArray(menus.id, subtree))
      .returning({ id: menus.id });
    return deleted.map((row) => row.id);
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    const deletedIds = await this.database.db.transaction(async (tx) => {
      await this.acquireHierarchyLock(tx);
      const [existing] = await tx
        .select({ id: menus.id })
        .from(menus)
        .where(eq(menus.id, id))
        .limit(1)
        .for('update');
      if (!existing) throw BusinessException.notFound('Menu not found.');
      return this.deleteSubtreesInTx([id], tx);
    });
    await this.audit.record({
      actorUserId: actor.id,
      action: 'menu.delete',
      entityType: 'menu',
      entityId: id,
      after: { deleted_ids: deletedIds },
    });
  }

  async bulkDelete(dto: BulkDeleteDto, actor: AuthenticatedUser) {
    const deletedIds = await this.database.db.transaction(async (tx) => {
      await this.acquireHierarchyLock(tx);
      return this.deleteSubtreesInTx(dto.ids, tx);
    });
    if (deletedIds.length > 0) {
      await this.audit.record({
        actorUserId: actor.id,
        action: 'menu.bulk_delete',
        entityType: 'menu',
        entityId: null,
        after: { ids: deletedIds },
      });
    }
    return { deleted: deletedIds.length };
  }

  async reorder(dto: ReorderMenusDto, actor: AuthenticatedUser): Promise<void> {
    const ids = dto.items.map((item) => item.id);
    await this.database.db.transaction(async (tx) => {
      await this.acquireHierarchyLock(tx);
      const rows = await tx
        .select({ id: menus.id, parentId: menus.parentId })
        .from(menus)
        .where(inArray(menus.id, ids))
        .for('update');
      if (rows.length !== ids.length) {
        throw BusinessException.notFound('Menu not found.');
      }
      const parents = new Set(rows.map((row) => row.parentId));
      if (parents.size > 1) {
        throw BusinessException.validation(
          'items',
          'All items must share the same parent.',
        );
      }
      for (const item of dto.items) {
        const [updated] = await tx
          .update(menus)
          .set({ sortOrder: item.sort_order, updatedBy: actor.id })
          .where(eq(menus.id, item.id))
          .returning({ id: menus.id });
        if (!updated) {
          throw BusinessException.notFound('Menu not found.');
        }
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
