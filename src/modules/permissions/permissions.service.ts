import { Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import { DatabaseService, type Database } from '../../database/database.service.js';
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
import {
  runDataTable,
  type DataTableConfig,
  type DataTableQueryDto,
} from '../../common/query/data-table.js';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { AuditService } from '../audit/audit.service.js';
import { PermissionService } from '../rbac/permission.service.js';
import type {
  BulkDeleteDto,
  CreatePermissionDto,
  UpdatePermissionDto,
} from './permissions.dto.js';
import {
  toPermissionResponse,
  type PermissionResponse,
} from './permissions.mapper.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Transaction;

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
  },
  defaultSort: 'code',
  tieBreaker: permissions.id,
};

function notFound(): BusinessException {
  return new BusinessException({
    status: 404,
    code: 'NOT_FOUND',
    message: 'Permission tidak ditemukan.',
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
    const groupName = dto.group_name?.trim() || deriveGroupName(dto.code);
    let created: { row: PermissionRow; superRoleId: number | null };
    try {
      created = await this.database.db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(permissions)
          .values({
            code: dto.code,
            name: dto.name,
            groupName,
            description: dto.description || null,
            isActive: dto.is_active ?? true,
            createdBy: actor.id,
            updatedBy: actor.id,
          })
          .returning();

        // new permissions are automatically granted to the super-admin role
        const [superRole] = await tx
          .select({ id: roles.id })
          .from(roles)
          .where(eq(roles.isSuperAdmin, true))
          .limit(1);
        if (superRole) {
          await tx
            .insert(rolePermissions)
            .values({
              roleId: superRole.id,
              permissionId: inserted.id,
              createdBy: actor.id,
              updatedBy: actor.id,
            })
            .onConflictDoNothing();
        }
        return { row: inserted, superRoleId: superRole?.id ?? null };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('Code permission sudah digunakan.', 'code');
      }
      throw error;
    }

    const { row, superRoleId } = created;
    if (superRoleId !== null) {
      await this.permissionService.invalidateUsersWithRole(superRoleId);
    }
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
    if (!current) throw notFound();

    const hasUpdate =
      dto.code !== undefined ||
      dto.name !== undefined ||
      dto.group_name !== undefined ||
      dto.description !== undefined ||
      dto.is_active !== undefined;
    if (!hasUpdate) {
      throw validation('body', 'Minimal satu field harus diisi.');
    }

    const updates: Partial<typeof permissions.$inferInsert> = { updatedBy: actor.id };
    if (dto.code !== undefined) {
      updates.code = dto.code;
      updates.groupName =
        dto.group_name !== undefined
          ? dto.group_name || null
          : deriveGroupName(dto.code);
    }
    if (dto.name !== undefined) updates.name = dto.name;
    if (dto.group_name !== undefined && dto.code === undefined) {
      updates.groupName = dto.group_name || null;
    }
    if (dto.description !== undefined) updates.description = dto.description || null;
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
        throw conflict('Code permission sudah digunakan.', 'code');
      }
      throw error;
    }
    if (!row) throw notFound();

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
    executor: Executor = this.database.db,
  ): Promise<void> {
    const roleUsage = await executor
      .select({ permissionId: rolePermissions.permissionId })
      .from(rolePermissions)
      .where(inArray(rolePermissions.permissionId, ids));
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
      throw conflict('Permission masih dipakai dan tidak dapat dihapus.');
    }
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    const [current] = await this.database.db
      .select()
      .from(permissions)
      .where(eq(permissions.id, id))
      .limit(1);
    if (!current) throw notFound();
    await this.assertDeletable([id]);
    await this.database.db.delete(permissions).where(eq(permissions.id, id));
    await this.audit.record({
      actorUserId: actor.id,
      action: 'permission.delete',
      entityType: 'permission',
      entityId: id,
      before: { code: current.code },
    });
  }

  async bulkDelete(dto: BulkDeleteDto, actor: AuthenticatedUser) {
    const deleted = await this.database.db.transaction(async (tx) => {
      const locked = await tx
        .select({ id: permissions.id })
        .from(permissions)
        .where(inArray(permissions.id, dto.ids))
        .for('update');
      const existingIds = locked.map((row) => row.id);
      if (existingIds.length === 0) return [];

      await this.assertDeletable(existingIds, tx);
      return tx
        .delete(permissions)
        .where(inArray(permissions.id, existingIds))
        .returning({ id: permissions.id });
    });

    if (deleted.length > 0) {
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
