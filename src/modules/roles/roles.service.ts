import { Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import { DatabaseService, type Database } from '../../database/database.service.js';
import {
  permissions,
  rolePermissions,
  roles,
  userRoles,
  type RoleRow,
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
import type { BulkDeleteDto, CreateRoleDto, UpdateRoleDto } from './roles.dto.js';
import { toRoleResponse, type RoleDetail, type RoleResponse } from './roles.mapper.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Transaction;

const TABLE_CONFIG: DataTableConfig = {
  searchable: [roles.code, roles.name],
  sortable: {
    code: roles.code,
    name: roles.name,
    description: roles.description,
    is_active: roles.isActive,
    created_at: roles.createdAt,
  },
  filterable: {
    code: roles.code,
    name: roles.name,
    description: roles.description,
    is_active: roles.isActive,
  },
  defaultSort: 'name',
  tieBreaker: roles.id,
};

function notFound(): BusinessException {
  return new BusinessException({
    status: 404,
    code: 'NOT_FOUND',
    message: 'Role tidak ditemukan.',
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
export class RolesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly permissionService: PermissionService,
  ) {}

  private async countsFor(roleIds: number[]) {
    const permCounts = new Map<number, number>();
    const userCounts = new Map<number, number>();
    if (roleIds.length === 0) return { permCounts, userCounts };
    const permRows = await this.database.db
      .select({ roleId: rolePermissions.roleId, count: sql<number>`count(*)::int` })
      .from(rolePermissions)
      .where(inArray(rolePermissions.roleId, roleIds))
      .groupBy(rolePermissions.roleId);
    const userRows = await this.database.db
      .select({ roleId: userRoles.roleId, count: sql<number>`count(*)::int` })
      .from(userRoles)
      .where(inArray(userRoles.roleId, roleIds))
      .groupBy(userRoles.roleId);
    for (const row of permRows) permCounts.set(row.roleId, row.count);
    for (const row of userRows) userCounts.set(row.roleId, row.count);
    return { permCounts, userCounts };
  }

  private async toResponse(row: RoleRow): Promise<RoleResponse> {
    const { permCounts, userCounts } = await this.countsFor([row.id]);
    return toRoleResponse(row, {
      permissions: permCounts.get(row.id) ?? 0,
      users: userCounts.get(row.id) ?? 0,
    });
  }

  async list(query: DataTableQueryDto) {
    const result = await runDataTable<RoleRow>({
      db: this.database.db,
      table: roles,
      query,
      config: TABLE_CONFIG,
    });
    const { permCounts, userCounts } = await this.countsFor(
      result.rows.map((row) => row.id),
    );
    return {
      rows: result.rows.map((row) =>
        toRoleResponse(row, {
          permissions: permCounts.get(row.id) ?? 0,
          users: userCounts.get(row.id) ?? 0,
        }),
      ),
      total: result.total,
      page: result.page,
      perPage: result.perPage,
    };
  }

  async findById(id: number): Promise<RoleDetail> {
    const [row] = await this.database.db
      .select()
      .from(roles)
      .where(eq(roles.id, id))
      .limit(1);
    if (!row) throw notFound();
    const permRows = await this.database.db
      .select({ id: permissions.id, code: permissions.code, name: permissions.name })
      .from(rolePermissions)
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(eq(rolePermissions.roleId, id));
    return {
      ...(await this.toResponse(row)),
      permissions: permRows,
    };
  }

  async create(dto: CreateRoleDto, actor: AuthenticatedUser): Promise<RoleResponse> {
    try {
      const [row] = await this.database.db
        .insert(roles)
        .values({
          code: dto.code,
          name: dto.name,
          description: dto.description || null,
          isActive: dto.is_active ?? true,
          isSuperAdmin: false,
          createdBy: actor.id,
          updatedBy: actor.id,
        })
        .returning();
      await this.audit.record({
        actorUserId: actor.id,
        action: 'role.create',
        entityType: 'role',
        entityId: row.id,
        after: { code: row.code },
      });
      return this.toResponse(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('Code role sudah digunakan.', 'code');
      }
      throw error;
    }
  }

  async update(id: number, dto: UpdateRoleDto, actor: AuthenticatedUser): Promise<RoleResponse> {
    const [current] = await this.database.db
      .select()
      .from(roles)
      .where(eq(roles.id, id))
      .limit(1);
    if (!current) throw notFound();

    const hasUpdate =
      dto.code !== undefined ||
      dto.name !== undefined ||
      dto.description !== undefined ||
      dto.is_active !== undefined;
    if (!hasUpdate) {
      throw validation('body', 'Minimal satu field harus diisi.');
    }

    const updates: Partial<typeof roles.$inferInsert> = { updatedBy: actor.id };
    if (dto.code !== undefined) updates.code = dto.code;
    if (dto.name !== undefined) updates.name = dto.name;
    if (dto.description !== undefined) updates.description = dto.description || null;
    if (dto.is_active !== undefined) {
      if (current.isSuperAdmin && !dto.is_active) {
        throw conflict('Role super-admin tidak dapat dinonaktifkan.');
      }
      updates.isActive = dto.is_active;
    }

    let row: typeof roles.$inferSelect | undefined;
    try {
      [row] = await this.database.db
        .update(roles)
        .set(updates)
        .where(eq(roles.id, id))
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('Code role sudah digunakan.', 'code');
      }
      throw error;
    }
    if (!row) throw notFound();

    if (updates.isActive !== undefined) {
      await this.permissionService.invalidateUsersWithRole(id);
    }
    await this.audit.record({
      actorUserId: actor.id,
      action: 'role.update',
      entityType: 'role',
      entityId: id,
      after: toRoleResponse(row),
    });
    return this.toResponse(row);
  }

  private async assertDeletable(
    ids: number[],
    executor: Executor = this.database.db,
  ): Promise<void> {
    const rows = await executor
      .select({ id: roles.id, isSuperAdmin: roles.isSuperAdmin })
      .from(roles)
      .where(inArray(roles.id, ids));
    if (rows.some((row) => row.isSuperAdmin)) {
      throw conflict('Role super-admin tidak dapat dihapus.');
    }
    const usage = await executor
      .select({ roleId: userRoles.roleId, count: sql<number>`count(*)::int` })
      .from(userRoles)
      .where(inArray(userRoles.roleId, ids))
      .groupBy(userRoles.roleId);
    if (usage.length > 0) {
      throw conflict('Role masih dipakai oleh user dan tidak dapat dihapus.');
    }
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    const [current] = await this.database.db
      .select()
      .from(roles)
      .where(eq(roles.id, id))
      .limit(1);
    if (!current) throw notFound();
    await this.assertDeletable([id]);
    await this.database.db.delete(roles).where(eq(roles.id, id));
    await this.audit.record({
      actorUserId: actor.id,
      action: 'role.delete',
      entityType: 'role',
      entityId: id,
      before: { code: current.code },
    });
  }

  async bulkDelete(dto: BulkDeleteDto, actor: AuthenticatedUser) {
    const deleted = await this.database.db.transaction(async (tx) => {
      const locked = await tx
        .select({ id: roles.id })
        .from(roles)
        .where(inArray(roles.id, dto.ids))
        .for('update');
      const existingIds = locked.map((row) => row.id);
      if (existingIds.length === 0) return [];

      await this.assertDeletable(existingIds, tx);
      return tx
        .delete(roles)
        .where(inArray(roles.id, existingIds))
        .returning({ id: roles.id });
    });

    if (deleted.length > 0) {
      await this.audit.record({
        actorUserId: actor.id,
        action: 'role.bulk_delete',
        entityType: 'role',
        entityId: null,
        after: { ids: deleted.map((row) => row.id) },
      });
    }
    return { deleted: deleted.length };
  }
}
