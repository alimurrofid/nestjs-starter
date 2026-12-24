import { Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import {
  DatabaseService,
  type DbExecutor,
  type DbTransaction,
} from '../../database/database.service.js';
import {
  permissions,
  rolePermissions,
  roles,
  userRoles,
  type RoleRow,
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
import type { CreateRoleDto, UpdateRoleDto } from './roles.dto.js';
import {
  toRoleResponse,
  type RoleDetail,
  type RoleResponse,
} from './roles.mapper.js';

const permissionsCountSql = sql`(
  select count(*)::int
  from r_role_permissions rp
  where rp.role_id = ${roles.id}
)`;

const usersCountSql = sql`(
  select count(*)::int
  from r_user_roles ur
  where ur.role_id = ${roles.id}
)`;

const TABLE_CONFIG: DataTableConfig = {
  searchable: [roles.code, roles.name],
  sortable: {
    code: roles.code,
    name: roles.name,
    description: roles.description,
    is_active: roles.isActive,
    is_super_admin: roles.isSuperAdmin,
    created_at: roles.createdAt,
  },
  filterable: {
    code: roles.code,
    name: roles.name,
    description: roles.description,
    is_active: roles.isActive,
    is_super_admin: roles.isSuperAdmin,
    created_at: roles.createdAt,
  },
  customFilters: {
    permissions_count: {
      expression: permissionsCountSql,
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
    permissions_count: permissionsCountSql,
    users_count: usersCountSql,
  },
  defaultSort: 'name',
  tieBreaker: roles.id,
};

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
      .select({
        roleId: rolePermissions.roleId,
        count: sql<number>`count(*)::int`,
      })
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
    if (!row) throw BusinessException.notFound('Role not found.');
    const permRows = await this.database.db
      .select({
        m_permissions_id: permissions.id,
        code: permissions.code,
        name: permissions.name,
      })
      .from(rolePermissions)
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(eq(rolePermissions.roleId, id))
      .orderBy(permissions.code);
    return {
      ...(await this.toResponse(row)),
      permissions: permRows,
    };
  }

  async create(
    dto: CreateRoleDto,
    actor: AuthenticatedUser,
  ): Promise<RoleResponse> {
    try {
      const [row] = await this.database.db
        .insert(roles)
        .values({
          code: dto.code,
          name: dto.name,
          description: trimNullable(dto.description) ?? null,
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
        throw BusinessException.conflict(
          'Role code is already in use.',
          'code',
        );
      }
      throw error;
    }
  }

  async update(
    id: number,
    dto: UpdateRoleDto,
    actor: AuthenticatedUser,
  ): Promise<RoleResponse> {
    const [current] = await this.database.db
      .select()
      .from(roles)
      .where(eq(roles.id, id))
      .limit(1);
    if (!current) throw BusinessException.notFound('Role not found.');

    if (!hasDefinedFields(dto)) {
      throw BusinessException.validation(
        'body',
        'At least one field must be provided.',
      );
    }

    const updates: Partial<typeof roles.$inferInsert> = { updatedBy: actor.id };
    if (dto.name !== undefined) updates.name = dto.name;
    if (dto.description !== undefined) {
      updates.description = trimNullable(dto.description) ?? null;
    }
    if (dto.is_active !== undefined) {
      if (current.isSuperAdmin && !dto.is_active) {
        throw BusinessException.conflict(
          'The super-admin role cannot be deactivated.',
        );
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
        throw BusinessException.conflict(
          'Role code is already in use.',
          'code',
        );
      }
      throw error;
    }
    if (!row) throw BusinessException.notFound('Role not found.');

    if (updates.isActive !== undefined) {
      await this.permissionService.invalidateUsersWithRole(id);
    }
    const response = await this.toResponse(row);
    await this.audit.record({
      actorUserId: actor.id,
      action: 'role.update',
      entityType: 'role',
      entityId: id,
      after: response,
    });
    return response;
  }

  private async assertDeletable(
    lockedRows: { id: number; isSuperAdmin: boolean }[],
    executor: DbExecutor,
  ): Promise<void> {
    if (lockedRows.some((row) => row.isSuperAdmin)) {
      throw BusinessException.conflict(
        'The super-admin role cannot be deleted.',
      );
    }
    const ids = lockedRows.map((row) => row.id);
    const usage = await executor
      .select({ roleId: userRoles.roleId, count: sql<number>`count(*)::int` })
      .from(userRoles)
      .where(inArray(userRoles.roleId, ids))
      .groupBy(userRoles.roleId);
    if (usage.length > 0) {
      throw BusinessException.conflict(
        'Role is still assigned to users and cannot be deleted.',
      );
    }
  }

  private async deleteRolesInTx(
    ids: number[],
    tx: DbTransaction,
  ): Promise<{ id: number; code: string }[]> {
    const locked = await tx
      .select({
        id: roles.id,
        code: roles.code,
        isSuperAdmin: roles.isSuperAdmin,
      })
      .from(roles)
      .where(inArray(roles.id, ids))
      .for('update');
    if (locked.length === 0) return [];

    await this.assertDeletable(locked, tx);
    return tx
      .delete(roles)
      .where(
        inArray(
          roles.id,
          locked.map((row) => row.id),
        ),
      )
      .returning({ id: roles.id, code: roles.code });
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    const deleted = await this.database.db.transaction(async (tx) => {
      const rows = await this.deleteRolesInTx([id], tx);
      if (rows.length === 0) {
        throw BusinessException.notFound('Role not found.');
      }
      return rows[0];
    });
    await this.audit.record({
      actorUserId: actor.id,
      action: 'role.delete',
      entityType: 'role',
      entityId: id,
      before: { code: deleted.code },
    });
  }

  async bulkDelete(dto: BulkDeleteDto, actor: AuthenticatedUser) {
    const deleted = await this.database.db.transaction((tx) =>
      this.deleteRolesInTx(dto.ids, tx),
    );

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
