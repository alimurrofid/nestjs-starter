import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  DatabaseService,
  type DbExecutor,
  type DbTransaction,
} from '../../database/database.service.js';
import {
  menus,
  permissions,
  rolePermissions,
  roles,
  userPermissions,
  type PermissionRow,
} from '../../database/schema/index.js';
import { isUniqueViolation } from '../../common/errors/pg-error.js';
import { BusinessException } from '../../common/errors/business.exception.js';
import type { BulkDeleteDto } from '../../common/dto/bulk-delete.dto.js';
import {
  runDataTable,
  type DataTableConfig,
  type DataTableQueryDto,
} from '../../common/query/data-table.js';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { hasDefinedFields, trimNullable } from '../../common/utils/dto.js';
import { AuditService } from '../audit/audit.service.js';
import { PermissionService } from '../rbac/permission.service.js';
import type {
  CreatePermissionDto,
  UpdatePermissionDto,
} from './permissions.dto.js';
import {
  toPermissionResponse,
  type PermissionResponse,
} from './permissions.mapper.js';

const rolesCountSql = sql`(
  select count(*)::int
  from r_role_permissions rp
  where rp.permission_id = ${permissions.id}
)`;

const usersCountSql = sql`(
  select count(*)::int
  from r_user_permissions up
  where up.permission_id = ${permissions.id}
)`;

const TABLE_CONFIG: DataTableConfig = {
  searchable: [permissions.code, permissions.name, permissions.groupName],
  sortable: {
    code: permissions.code,
    name: permissions.name,
    description: permissions.description,
    group_name: permissions.groupName,
    is_active: permissions.isActive,
    created_at: permissions.createdAt,
  },
  filterable: {
    code: permissions.code,
    name: permissions.name,
    group_name: permissions.groupName,
    description: permissions.description,
    is_active: permissions.isActive,
    created_at: permissions.createdAt,
  },
  customFilters: {
    roles_count: {
      expression: rolesCountSql,
      type: 'integer',
      nullable: false,
    },
    users_count: {
      expression: usersCountSql,
      type: 'integer',
      nullable: false,
    },
  },
  customSort: {
    roles_count: rolesCountSql,
    users_count: usersCountSql,
  },
  defaultSort: 'code',
  tieBreaker: permissions.id,
};

function deriveGroupName(code: string): string {
  const segments = code.split('.');
  return segments.length > 1 ? segments.slice(0, -1).join('.') : code;
}

@Injectable()
export class PermissionsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly permissionService: PermissionService,
  ) {}

  private async countsFor(permissionIds: number[]) {
    const roleCounts = new Map<number, number>();
    const userCounts = new Map<number, number>();
    if (permissionIds.length === 0) return { roleCounts, userCounts };
    const roleRows = await this.database.db
      .select({
        permissionId: rolePermissions.permissionId,
        count: sql<number>`count(*)::int`,
      })
      .from(rolePermissions)
      .where(inArray(rolePermissions.permissionId, permissionIds))
      .groupBy(rolePermissions.permissionId);
    const userRows = await this.database.db
      .select({
        permissionId: userPermissions.permissionId,
        count: sql<number>`count(*)::int`,
      })
      .from(userPermissions)
      .where(inArray(userPermissions.permissionId, permissionIds))
      .groupBy(userPermissions.permissionId);
    for (const row of roleRows) roleCounts.set(row.permissionId, row.count);
    for (const row of userRows) userCounts.set(row.permissionId, row.count);
    return { roleCounts, userCounts };
  }

  private async toResponse(row: PermissionRow): Promise<PermissionResponse> {
    const { roleCounts, userCounts } = await this.countsFor([row.id]);
    return toPermissionResponse(row, {
      roles: roleCounts.get(row.id) ?? 0,
      users: userCounts.get(row.id) ?? 0,
    });
  }

  async list(query: DataTableQueryDto) {
    const result = await runDataTable<PermissionRow>({
      db: this.database.db,
      table: permissions,
      query,
      config: TABLE_CONFIG,
    });
    const { roleCounts, userCounts } = await this.countsFor(
      result.rows.map((row) => row.id),
    );
    return {
      rows: result.rows.map((row) =>
        toPermissionResponse(row, {
          roles: roleCounts.get(row.id) ?? 0,
          users: userCounts.get(row.id) ?? 0,
        }),
      ),
      total: result.total,
      page: result.page,
      perPage: result.perPage,
    };
  }

  async create(dto: CreatePermissionDto, actor: AuthenticatedUser): Promise<PermissionResponse> {
    const groupName = trimNullable(dto.group_name) ?? deriveGroupName(dto.code);
    let row: PermissionRow;
    try {
      [row] = await this.database.db
        .insert(permissions)
        .values({
          code: dto.code,
          name: dto.name,
          groupName,
          description: trimNullable(dto.description) ?? null,
          isActive: dto.is_active ?? true,
          createdBy: actor.id,
          updatedBy: actor.id,
        })
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw BusinessException.conflict('Code permission sudah digunakan.', 'code');
      }
      throw error;
    }

    await this.permissionService.invalidateSuperAdmins();
    await this.audit.record({
      actorUserId: actor.id,
      action: 'permission.create',
      entityType: 'permission',
      entityId: row.id,
      after: { code: row.code },
    });
    return this.toResponse(row);
  }

  async update(
    id: number,
    dto: UpdatePermissionDto,
    actor: AuthenticatedUser,
  ): Promise<PermissionResponse> {
    const [current] = await this.database.db
      .select()
      .from(permissions)
      .where(eq(permissions.id, id))
      .limit(1);
    if (!current) {
      throw BusinessException.notFound('Permission tidak ditemukan.');
    }

    if (!hasDefinedFields(dto)) {
      throw BusinessException.validation('body', 'Minimal satu field harus diisi.');
    }

    const updates: Partial<typeof permissions.$inferInsert> = { updatedBy: actor.id };
    if (dto.code !== undefined) {
      updates.code = dto.code;
      updates.groupName =
        dto.group_name !== undefined
          ? (trimNullable(dto.group_name) ?? null)
          : deriveGroupName(dto.code);
    }
    if (dto.name !== undefined) updates.name = dto.name;
    if (dto.group_name !== undefined && dto.code === undefined) {
      updates.groupName = trimNullable(dto.group_name) ?? null;
    }
    if (dto.description !== undefined) {
      updates.description = trimNullable(dto.description) ?? null;
    }
    if (dto.is_active !== undefined) updates.isActive = dto.is_active;

    let row: typeof permissions.$inferSelect | undefined;
    try {
      [row] = await this.database.db
        .update(permissions)
        .set(updates)
        .where(eq(permissions.id, id))
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw BusinessException.conflict('Code permission sudah digunakan.', 'code');
      }
      throw error;
    }
    if (!row) {
      throw BusinessException.notFound('Permission tidak ditemukan.');
    }

    if (dto.is_active !== undefined || dto.code !== undefined) {
      await this.permissionService.invalidateUsersWithPermission(id);
    }
    await this.audit.record({
      actorUserId: actor.id,
      action: 'permission.update',
      entityType: 'permission',
      entityId: id,
      after: toPermissionResponse(row),
    });
    return this.toResponse(row);
  }

  private async assertDeletable(
    ids: number[],
    executor: DbExecutor,
  ): Promise<void> {
    // Super-admin receives active permissions dynamically and never relies on r_role_permissions rows.
    const roleUsage = await executor
      .select({ permissionId: rolePermissions.permissionId })
      .from(rolePermissions)
      .innerJoin(roles, eq(roles.id, rolePermissions.roleId))
      .where(
        and(
          inArray(rolePermissions.permissionId, ids),
          eq(roles.isSuperAdmin, false),
        ),
      );
    const directUsage = await executor
      .select({ permissionId: userPermissions.permissionId })
      .from(userPermissions)
      .where(inArray(userPermissions.permissionId, ids));
    const menuUsage = await executor
      .select({ count: sql<number>`count(*)::int` })
      .from(menus)
      .where(inArray(menus.permissionId, ids));
    const menuCount = menuUsage[0]?.count ?? 0;
    if (roleUsage.length > 0 || directUsage.length > 0 || menuCount > 0) {
      throw BusinessException.conflict(
        'Permission masih dipakai dan tidak dapat dihapus.',
      );
    }
  }

  private async deletePermissionsInTx(
    ids: number[],
    tx: DbTransaction,
  ): Promise<{ id: number; code: string }[]> {
    const locked = await tx
      .select({ id: permissions.id })
      .from(permissions)
      .where(inArray(permissions.id, ids))
      .for('update');
    const existingIds = locked.map((row) => row.id);
    if (existingIds.length === 0) return [];

    await this.assertDeletable(existingIds, tx);
    return tx
      .delete(permissions)
      .where(inArray(permissions.id, existingIds))
      .returning({ id: permissions.id, code: permissions.code });
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    const deleted = await this.database.db.transaction(async (tx) => {
      const rows = await this.deletePermissionsInTx([id], tx);
      if (rows.length === 0) {
        throw BusinessException.notFound('Permission tidak ditemukan.');
      }
      return rows[0];
    });
    await this.permissionService.invalidateSuperAdmins();
    await this.audit.record({
      actorUserId: actor.id,
      action: 'permission.delete',
      entityType: 'permission',
      entityId: id,
      before: { code: deleted.code },
    });
  }

  async bulkDelete(dto: BulkDeleteDto, actor: AuthenticatedUser) {
    const deleted = await this.database.db.transaction((tx) =>
      this.deletePermissionsInTx(dto.ids, tx),
    );

    if (deleted.length > 0) {
      await this.permissionService.invalidateSuperAdmins();
      await this.audit.record({
        actorUserId: actor.id,
        action: 'permission.bulk_delete',
        entityType: 'permission',
        entityId: null,
        after: { ids: deleted.map((row) => row.id) },
      });
    }
    return { deleted: deleted.length };
  }
}
