import { Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service.js';
import {
  permissions,
  rolePermissions,
  roles,
  userPermissions,
  userRoles,
  users,
  type UserRow,
} from '../../database/schema/index.js';
import { BusinessException } from '../../common/errors/business.exception.js';
import {
  runDataTable,
  type DataTableConfig,
  type DataTableQueryDto,
} from '../../common/query/data-table.js';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { AuditService } from '../audit/audit.service.js';
import { PermissionService } from '../rbac/permission.service.js';
import { toUserAccessResponse } from './access.mapper.js';
import type { SetRolePermissionsDto, SetUserAccessDto } from './access.dto.js';

const USER_ACCESS_CONFIG: DataTableConfig = {
  searchable: [users.name, users.username, users.email],
  sortable: {
    name: users.name,
    username: users.username,
    email: users.email,
    is_active: users.isActive,
    created_at: users.createdAt,
  },
  filterable: {
    name: users.name,
    username: users.username,
    email: users.email,
    is_active: users.isActive,
  },
  defaultSort: 'created_at',
  defaultDir: 'desc',
  tieBreaker: users.id,
};

interface RawEffectivePermissionRow extends Record<string, unknown> {
  user_id: number | string;
  permission_code: string;
}

type EffectivePermissionsByUser = Map<number, string[]>;

function emptyEffectivePermissions(): EffectivePermissionsByUser {
  return new Map<number, string[]>();
}

function notFound(message: string): BusinessException {
  return new BusinessException({ status: 404, code: 'NOT_FOUND', message });
}

function conflict(message: string): BusinessException {
  return new BusinessException({ status: 409, code: 'CONFLICT', message });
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
export class AccessService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly permissionService: PermissionService,
  ) {}

  async listRolePermissions() {
    const roleRows = await this.database.db
      .select()
      .from(roles)
      .orderBy(roles.id)
      .limit(500);
    if (roleRows.length === 0) return [];
    const roleIds = roleRows.map((row) => row.id);

    const permLinks = await this.database.db
      .select({
        roleId: rolePermissions.roleId,
        permissionId: rolePermissions.permissionId,
      })
      .from(rolePermissions)
      .where(inArray(rolePermissions.roleId, roleIds));
    const userCounts = await this.database.db
      .select({ roleId: userRoles.roleId, count: sql<number>`count(*)::int` })
      .from(userRoles)
      .where(inArray(userRoles.roleId, roleIds))
      .groupBy(userRoles.roleId);

    const permIdsByRole = new Map<number, number[]>();
    for (const link of permLinks) {
      const list = permIdsByRole.get(link.roleId) ?? [];
      list.push(link.permissionId);
      permIdsByRole.set(link.roleId, list);
    }
    const userCountByRole = new Map(userCounts.map((row) => [row.roleId, row.count]));

    return roleRows.map((role) => {
      const ids = (permIdsByRole.get(role.id) ?? []).sort((a, b) => a - b);
      return {
        id: role.id,
        code: role.code,
        name: role.name,
        is_active: role.isActive,
        is_super_admin: role.isSuperAdmin,
        permission_ids: ids,
        permissions_count: ids.length,
        users_count: userCountByRole.get(role.id) ?? 0,
      };
    });
  }

  async setRolePermissions(
    roleId: number,
    dto: SetRolePermissionsDto,
    actor: AuthenticatedUser,
  ) {
    const [role] = await this.database.db
      .select()
      .from(roles)
      .where(eq(roles.id, roleId))
      .limit(1);
    if (!role) throw notFound('Role tidak ditemukan.');
    if (role.isSuperAdmin) {
      throw conflict('Permission role super-admin tidak dapat diubah.');
    }

    const permRows = await this.database.db
      .select({ id: permissions.id, isActive: permissions.isActive })
      .from(permissions)
      .where(inArray(permissions.id, dto.permissions));
    if (permRows.length !== dto.permissions.length) {
      throw validation('permissions', 'Salah satu permission tidak ditemukan.');
    }
    if (permRows.some((row) => !row.isActive)) {
      throw validation('permissions', 'Permission nonaktif tidak dapat ditugaskan.');
    }

    await this.database.db.transaction(async (tx) => {
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
      if (dto.permissions.length > 0) {
        await tx.insert(rolePermissions).values(
          dto.permissions.map((permissionId) => ({
            roleId,
            permissionId,
            createdBy: actor.id,
          })),
        );
      }
    });

    await this.permissionService.invalidateUsersWithRole(roleId);
    await this.audit.record({
      actorUserId: actor.id,
      action: 'role_permissions.replace',
      entityType: 'role',
      entityId: roleId,
      after: { permission_ids: dto.permissions },
    });

    const permIds = permRows.map((row) => row.id).sort((a, b) => a - b);
    const userCount = await this.database.db
      .select({ count: sql<number>`count(*)::int` })
      .from(userRoles)
      .where(eq(userRoles.roleId, roleId));
    return {
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      is_active: role.isActive,
      is_super_admin: role.isSuperAdmin,
      permission_ids: permIds,
      permissions_count: permIds.length,
      users_count: userCount[0]?.count ?? 0,
      created_at: role.createdAt.toISOString(),
      updated_at: role.updatedAt.toISOString(),
    };
  }

  /**
   * Loads effective permissions for a whole page in one query. The view covers
   * role and direct grants; super-admin users get all active permissions via
   * the UNION branch. This removes the previous N+1 call per user-access row.
   */
  private async loadEffectivePermissions(
    userIds: number[],
  ): Promise<EffectivePermissionsByUser> {
    if (userIds.length === 0) return emptyEffectivePermissions();

    const idList = sql.join(
      userIds.map((id) => sql`${id}`),
      sql`, `,
    );
    const result = await this.database.db.execute<RawEffectivePermissionRow>(sql`
      select v.user_id, v.permission_code
      from v_user_effective_permissions v
      where v.user_id in (${idList})
      union
      select ur.user_id, p.code as permission_code
      from r_user_roles ur
      join m_roles r on r.id = ur.role_id
      cross join m_permissions p
      where ur.user_id in (${idList})
        and r.is_super_admin = true
        and r.is_active = true
        and p.is_active = true
      order by user_id, permission_code
    `);

    const byUser: EffectivePermissionsByUser = new Map();
    for (const row of result.rows) {
      const userId = Number(row.user_id);
      const list = byUser.get(userId) ?? [];
      list.push(row.permission_code);
      byUser.set(userId, list);
    }
    return byUser;
  }

  async listUserAccess(query: DataTableQueryDto) {
    const result = await runDataTable<UserRow>({
      db: this.database.db,
      table: users,
      query,
      config: USER_ACCESS_CONFIG,
    });
    const userIds = result.rows.map((row) => row.id);
    const roleLinks = userIds.length
      ? await this.database.db
          .select({
            userId: userRoles.userId,
            id: roles.id,
            code: roles.code,
            name: roles.name,
          })
          .from(userRoles)
          .innerJoin(roles, eq(roles.id, userRoles.roleId))
          .where(inArray(userRoles.userId, userIds))
      : [];
    const directLinks = userIds.length
      ? await this.database.db
          .select({ userId: userPermissions.userId, permissionId: userPermissions.permissionId })
          .from(userPermissions)
          .where(inArray(userPermissions.userId, userIds))
      : [];

    const rolesByUser = new Map<number, { id: number; code: string; name: string }[]>();
    for (const link of roleLinks) {
      const list = rolesByUser.get(link.userId) ?? [];
      list.push({ id: link.id, code: link.code, name: link.name });
      rolesByUser.set(link.userId, list);
    }
    const directByUser = new Map<number, number[]>();
    for (const link of directLinks) {
      const list = directByUser.get(link.userId) ?? [];
      list.push(link.permissionId);
      directByUser.set(link.userId, list);
    }

    const effectiveByUser = await this.loadEffectivePermissions(userIds);
    const rows = result.rows.map((row) =>
      toUserAccessResponse({
        id: row.id,
        name: row.name,
        username: row.username,
        email: row.email,
        isActive: row.isActive,
        roles: rolesByUser.get(row.id) ?? [],
        directPermissionIds: directByUser.get(row.id) ?? [],
        effectivePermissions: effectiveByUser.get(row.id) ?? [],
      }),
    );
    return {
      rows,
      total: result.total,
      page: result.page,
      perPage: result.perPage,
    };
  }

  async setUserAccess(userId: number, dto: SetUserAccessDto, actor: AuthenticatedUser) {
    const [user] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) throw notFound('User tidak ditemukan.');

    const roleRows = await this.database.db
      .select({ id: roles.id, isActive: roles.isActive, isSuperAdmin: roles.isSuperAdmin })
      .from(roles)
      .where(inArray(roles.id, dto.roles));
    if (roleRows.length !== dto.roles.length) {
      throw validation('roles', 'Salah satu role tidak ditemukan.');
    }
    if (roleRows.some((row) => !row.isActive)) {
      throw validation('roles', 'Role nonaktif tidak dapat ditugaskan.');
    }

    const permRows = await this.database.db
      .select({ id: permissions.id, isActive: permissions.isActive })
      .from(permissions)
      .where(inArray(permissions.id, dto.direct_permissions));
    if (permRows.length !== dto.direct_permissions.length) {
      throw validation('direct_permissions', 'Salah satu permission tidak ditemukan.');
    }
    if (permRows.some((row) => !row.isActive)) {
      throw validation('direct_permissions', 'Permission nonaktif tidak dapat ditugaskan.');
    }

    const assignsSuper = roleRows.some((row) => row.isSuperAdmin);
    const targetIsSuper = await this.permissionService.isSuperAdminUser(userId);
    const actorIsSuper = await this.permissionService.isSuperAdminUser(actor.id);

    if (assignsSuper && !actorIsSuper) {
      throw new BusinessException({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Hanya super-admin yang dapat memberikan role super-admin.',
      });
    }
    if (targetIsSuper && !assignsSuper && !actorIsSuper) {
      throw new BusinessException({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Hanya super-admin yang dapat mencabut role super-admin.',
      });
    }
    if (userId === actor.id && targetIsSuper && !assignsSuper) {
      throw conflict('Tidak dapat mencabut role super-admin dari akun sendiri.');
    }
    if (targetIsSuper && !assignsSuper) {
      const remaining = await this.countOtherSuperAdmins(userId);
      if (remaining === 0) {
        throw conflict('Harus selalu ada minimal satu user super-admin aktif.');
      }
    }

    await this.database.db.transaction(async (tx) => {
      await tx.delete(userRoles).where(eq(userRoles.userId, userId));
      await tx.delete(userPermissions).where(eq(userPermissions.userId, userId));
      if (dto.roles.length > 0) {
        await tx.insert(userRoles).values(
          dto.roles.map((roleId) => ({ userId, roleId, createdBy: actor.id })),
        );
      }
      if (dto.direct_permissions.length > 0) {
        await tx.insert(userPermissions).values(
          dto.direct_permissions.map((permissionId) => ({
            userId,
            permissionId,
            isAllowPermission: true,
            createdBy: actor.id,
          })),
        );
      }
    });

    this.permissionService.invalidate(userId);
    await this.audit.record({
      actorUserId: actor.id,
      action: 'user_access.replace',
      entityType: 'user',
      entityId: userId,
      after: { roles: dto.roles, direct_permissions: dto.direct_permissions },
    });

    const roleLinks = await this.database.db
      .select({ id: roles.id, code: roles.code, name: roles.name })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(eq(userRoles.userId, userId));
    const effective = await this.permissionService.getEffectivePermissions(userId);
    return {
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      is_active: user.isActive,
      roles: roleLinks,
      direct_permission_ids: dto.direct_permissions,
      effective_permissions: effective,
    };
  }

  private async countOtherSuperAdmins(excludeUserId: number): Promise<number> {
    const [row] = await this.database.db
      .select({ count: sql<number>`count(distinct ${users.id})::int` })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(
        sql`${roles.isSuperAdmin} = true and ${roles.isActive} = true and ${users.isActive} = true and ${users.id} <> ${excludeUserId}`,
      );
    return row?.count ?? 0;
  }
}
