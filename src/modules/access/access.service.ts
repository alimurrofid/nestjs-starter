import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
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
  escapeLike,
  runDataTable,
  type DataTableConfig,
  type DataTableQueryDto,
  type NormalizedFilterInput,
} from '../../common/query/data-table.js';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { AuditService } from '../audit/audit.service.js';
import { PermissionService } from '../rbac/permission.service.js';
import {
  acquireSuperAdminLock,
  lockAndCountOtherActiveSuperAdmins,
} from '../rbac/super-admin-lock.js';
import {
  toRolePermissionDetail,
  toRolePermissionSummary,
  toUserAccessResponse,
} from './access.mapper.js';
import type { SetRolePermissionsDto, SetUserAccessDto } from './access.dto.js';

type UserAccessRow = Pick<
  UserRow,
  'id' | 'name' | 'username' | 'email' | 'isActive'
>;

const USER_ACCESS_COLUMNS = {
  id: users.id,
  name: users.name,
  username: users.username,
  email: users.email,
  isActive: users.isActive,
};

const rolesAggregateSql = sql`(
  select coalesce(string_agg(r.name, ', ' order by r.name), '')
  from r_user_roles ur
  join m_roles r on r.m_roles_id = ur.role_id
  where ur.user_id = ${users.id}
)`;

const ROLES_TABLE_COLUMNS = {
  id: roles.id,
  code: roles.code,
  name: roles.name,
  isActive: roles.isActive,
  isSuperAdmin: roles.isSuperAdmin,
};

const roleUsersCountSql = sql`(
  select count(*)::int
  from r_user_roles ur
  where ur.role_id = ${roles.id}
)`;

const roleEffectivePermissionsCountSql = sql`(
  case
    when ${roles.isSuperAdmin} = true then (
      select count(*)::int
      from m_permissions p
      where p.is_active = true
    )
    else (
      select count(*)::int
      from r_role_permissions rp
      where rp.role_id = ${roles.id}
    )
  end
)`;

const ROLE_PERMISSIONS_TABLE_CONFIG: DataTableConfig = {
  searchable: [roles.code, roles.name],
  sortable: {
    code: roles.code,
    name: roles.name,
    is_active: roles.isActive,
    is_super_admin: roles.isSuperAdmin,
    created_at: roles.createdAt,
  },
  filterable: {
    code: roles.code,
    name: roles.name,
    is_active: roles.isActive,
    is_super_admin: roles.isSuperAdmin,
    created_at: roles.createdAt,
  },
  customFilters: {
    permissions_count: {
      expression: roleEffectivePermissionsCountSql,
      type: 'integer',
      nullable: false,
    },
    users_count: {
      expression: roleUsersCountSql,
      type: 'integer',
      nullable: false,
    },
  },
  customSort: {
    permissions_count: roleEffectivePermissionsCountSql,
    users_count: roleUsersCountSql,
  },
  defaultSort: 'name',
  defaultDir: 'asc',
  tieBreaker: roles.id,
};

const directPermissionsCountSql = sql`(
  select count(*)::int
  from r_user_permissions up
  where up.user_id = ${users.id}
)`;

function buildRoleMatchExists(condition: SQL): SQL {
  return sql`exists (
    select 1
    from r_user_roles ur
    join m_roles r on r.m_roles_id = ur.role_id
    where ur.user_id = ${users.id}
      and (${condition})
  )`;
}

export function buildRolesFilterCondition(filter: NormalizedFilterInput): SQL {
  const noRoles = sql`not exists (
    select 1 from r_user_roles ur where ur.user_id = ${users.id}
  )`;
  const hasRoles = sql`exists (
    select 1 from r_user_roles ur where ur.user_id = ${users.id}
  )`;

  switch (filter.operator) {
    case 'blank':
      return noRoles;
    case 'notBlank':
      return hasRoles;
    case 'contains': {
      const pattern = `%${escapeLike(String(filter.value ?? ''))}%`;
      return buildRoleMatchExists(
        sql`(r.name ilike ${pattern} escape '\\' or r.code ilike ${pattern} escape '\\')`,
      );
    }
    case 'startsWith': {
      const pattern = `${escapeLike(String(filter.value ?? ''))}%`;
      return buildRoleMatchExists(
        sql`(r.name ilike ${pattern} escape '\\' or r.code ilike ${pattern} escape '\\')`,
      );
    }
    case 'endsWith': {
      const pattern = `%${escapeLike(String(filter.value ?? ''))}`;
      return buildRoleMatchExists(
        sql`(r.name ilike ${pattern} escape '\\' or r.code ilike ${pattern} escape '\\')`,
      );
    }
    case 'equals':
      if (filter.value === null) return noRoles;
      return buildRoleMatchExists(
        sql`(r.name = ${String(filter.value)} or r.code = ${String(filter.value)})`,
      );
    case 'notEquals': {
      if (filter.value === null) return hasRoles;
      const target = String(filter.value);
      return sql`not ${buildRoleMatchExists(sql`(r.name = ${target} or r.code = ${target})`)}`;
    }
    case 'in':
    case 'notIn': {
      const values = Array.isArray(filter.value) ? filter.value : [];
      if (values.length === 0 || values.length > 100) {
        throw BusinessException.validation(
          'filters',
          `Operator ${filter.operator} requires 1–100 values.`,
        );
      }
      const hasNull = values.some((item) => item === null);
      const nonNull = values
        .filter((item): item is string | number | boolean => item !== null)
        .map((item) => String(item));
      if (nonNull.length === 0) {
        return filter.operator === 'in' ? noRoles : hasRoles;
      }
      const list = sql.join(
        nonNull.map((item) => sql`${item}`),
        sql`, `,
      );
      const anyMatch = buildRoleMatchExists(
        sql`(r.name in (${list}) or r.code in (${list}))`,
      );
      if (filter.operator === 'in') {
        return hasNull ? or(noRoles, anyMatch)! : anyMatch;
      }
      const noneMatch = sql`not ${anyMatch}`;
      return hasNull ? and(hasRoles, noneMatch)! : noneMatch;
    }
    default:
      throw BusinessException.validation(
        'filters',
        `Operator "${filter.operator}" is not supported for filter "roles".`,
      );
  }
}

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
    created_at: users.createdAt,
  },
  customFilters: {
    roles: {
      expression: rolesAggregateSql,
      type: 'string',
      nullable: true,
      custom: buildRolesFilterCondition,
    },
    direct_permissions: {
      expression: directPermissionsCountSql,
      type: 'integer',
      nullable: false,
    },
  },
  customSort: {
    roles: rolesAggregateSql,
    direct_permissions: directPermissionsCountSql,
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
    const regularRoleIds = roleRows
      .filter((row) => !row.isSuperAdmin)
      .map((row) => row.id);
    const hasSuperRole = roleRows.some((row) => row.isSuperAdmin);

    const [permLinks, activePermissions, userCounts] = await Promise.all([
      regularRoleIds.length > 0
        ? this.database.db
            .select({
              roleId: rolePermissions.roleId,
              permissionId: rolePermissions.permissionId,
            })
            .from(rolePermissions)
            .where(inArray(rolePermissions.roleId, regularRoleIds))
        : Promise.resolve([]),
      hasSuperRole
        ? this.database.db
            .select({ id: permissions.id })
            .from(permissions)
            .where(eq(permissions.isActive, true))
        : Promise.resolve([]),
      this.database.db
        .select({ roleId: userRoles.roleId, count: sql<number>`count(*)::int` })
        .from(userRoles)
        .where(inArray(userRoles.roleId, roleIds))
        .groupBy(userRoles.roleId),
    ]);

    const permIdsByRole = new Map<number, number[]>();
    for (const link of permLinks) {
      const list = permIdsByRole.get(link.roleId) ?? [];
      list.push(link.permissionId);
      permIdsByRole.set(link.roleId, list);
    }
    const activePermissionIds = activePermissions.map((row) => row.id);
    const userCountByRole = new Map(
      userCounts.map((row) => [row.roleId, row.count]),
    );

    return roleRows.map((role) =>
      toRolePermissionSummary(
        role,
        role.isSuperAdmin
          ? activePermissionIds
          : (permIdsByRole.get(role.id) ?? []),
        userCountByRole.get(role.id) ?? 0,
      ),
    );
  }

  async listRolePermissionsTable(query: DataTableQueryDto) {
    const result = await runDataTable<{
      id: number;
      code: string;
      name: string;
      isActive: boolean;
      isSuperAdmin: boolean;
    }>({
      db: this.database.db,
      table: roles,
      columns: ROLES_TABLE_COLUMNS,
      query,
      config: ROLE_PERMISSIONS_TABLE_CONFIG,
    });

    const roleIds = result.rows.map((row) => row.id);
    if (roleIds.length === 0) {
      return {
        rows: [],
        total: result.total,
        page: result.page,
        perPage: result.perPage,
      };
    }

    const regularRoleIds = result.rows
      .filter((row) => !row.isSuperAdmin)
      .map((row) => row.id);
    const hasSuperRole = result.rows.some((row) => row.isSuperAdmin);

    const [permLinks, activePermissions, userCounts] = await Promise.all([
      regularRoleIds.length > 0
        ? this.database.db
            .select({
              roleId: rolePermissions.roleId,
              permissionId: rolePermissions.permissionId,
            })
            .from(rolePermissions)
            .where(inArray(rolePermissions.roleId, regularRoleIds))
        : Promise.resolve([]),
      hasSuperRole
        ? this.database.db
            .select({ id: permissions.id })
            .from(permissions)
            .where(eq(permissions.isActive, true))
        : Promise.resolve([]),
      this.database.db
        .select({ roleId: userRoles.roleId, count: sql<number>`count(*)::int` })
        .from(userRoles)
        .where(inArray(userRoles.roleId, roleIds))
        .groupBy(userRoles.roleId),
    ]);

    const permIdsByRole = new Map<number, number[]>();
    for (const link of permLinks) {
      const list = permIdsByRole.get(link.roleId) ?? [];
      list.push(link.permissionId);
      permIdsByRole.set(link.roleId, list);
    }
    const activePermissionIds = activePermissions.map((row) => row.id);
    const userCountByRole = new Map(
      userCounts.map((row) => [row.roleId, row.count]),
    );

    return {
      rows: result.rows.map((role) =>
        toRolePermissionSummary(
          role,
          role.isSuperAdmin
            ? activePermissionIds
            : (permIdsByRole.get(role.id) ?? []),
          userCountByRole.get(role.id) ?? 0,
        ),
      ),
      total: result.total,
      page: result.page,
      perPage: result.perPage,
    };
  }

  async setRolePermissions(
    roleId: number,
    dto: SetRolePermissionsDto,
    actor: AuthenticatedUser,
  ) {
    let previousPermissionIds: number[] = [];
    let addedPermissionIds: number[] = [];
    let removedPermissionIds: number[] = [];

    const role = await this.database.db.transaction(async (tx) => {
      const [lockedRole] = await tx
        .select()
        .from(roles)
        .where(eq(roles.id, roleId))
        .limit(1)
        .for('update');
      if (!lockedRole) throw BusinessException.notFound('Role not found.');
      if (lockedRole.isSuperAdmin) {
        throw BusinessException.conflict(
          'Permissions for the super-admin role cannot be modified.',
        );
      }

      const permRows = dto.permissions.length
        ? await tx
            .select({ id: permissions.id, isActive: permissions.isActive })
            .from(permissions)
            .where(inArray(permissions.id, dto.permissions))
            .for('share')
        : [];
      if (permRows.length !== dto.permissions.length) {
        throw BusinessException.validation(
          'permissions',
          'One or more permissions were not found.',
        );
      }
      const existing = await tx
        .select({ permissionId: rolePermissions.permissionId })
        .from(rolePermissions)
        .where(eq(rolePermissions.roleId, roleId));

      const existingIds = new Set(existing.map((row) => row.permissionId));
      if (permRows.some((row) => !row.isActive && !existingIds.has(row.id))) {
        throw BusinessException.validation(
          'permissions',
          'Inactive permissions cannot be assigned.',
        );
      }

      const wantedIds = new Set(dto.permissions);

      addedPermissionIds = [...wantedIds].filter((id) => !existingIds.has(id));
      removedPermissionIds = [...existingIds].filter(
        (id) => !wantedIds.has(id),
      );
      previousPermissionIds = [...existingIds].sort((a, b) => a - b);

      if (removedPermissionIds.length > 0) {
        await tx
          .delete(rolePermissions)
          .where(
            and(
              eq(rolePermissions.roleId, roleId),
              inArray(rolePermissions.permissionId, removedPermissionIds),
            ),
          );
      }

      if (addedPermissionIds.length > 0) {
        await tx
          .insert(rolePermissions)
          .values(
            addedPermissionIds.map((permissionId) => ({
              roleId,
              permissionId,
              createdBy: actor.id,
              updatedBy: actor.id,
            })),
          )
          .onConflictDoNothing();
      }
      return lockedRole;
    });

    if (addedPermissionIds.length > 0 || removedPermissionIds.length > 0) {
      await this.permissionService.invalidateUsersWithRole(roleId);
    }

    if (addedPermissionIds.length > 0 || removedPermissionIds.length > 0) {
      await this.audit.record({
        actorUserId: actor.id,
        action: 'role_permissions.reconcile',
        entityType: 'role',
        entityId: roleId,
        before: { permission_ids: previousPermissionIds },
        after: {
          permission_ids: [...dto.permissions].sort((a, b) => a - b),
          added: addedPermissionIds,
          removed: removedPermissionIds,
        },
      });
    }

    const userCount = await this.database.db
      .select({ count: sql<number>`count(*)::int` })
      .from(userRoles)
      .where(eq(userRoles.roleId, roleId));
    return toRolePermissionDetail(
      role,
      dto.permissions,
      userCount[0]?.count ?? 0,
    );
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
    const result = await this.database.db
      .execute<RawEffectivePermissionRow>(sql`
      select v.user_id, v.permission_code
      from v_user_permissions v
      where v.user_id in (${idList})
      union
      select ur.user_id, p.code as permission_code
      from r_user_roles ur
      join m_users u on u.m_users_id = ur.user_id and u.is_active = true
      join m_roles r on r.m_roles_id = ur.role_id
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
    const result = await runDataTable<UserAccessRow>({
      db: this.database.db,
      table: users,
      columns: USER_ACCESS_COLUMNS,
      query,
      config: USER_ACCESS_CONFIG,
    });
    const userIds = result.rows.map((row) => row.id);
    const [roleLinks, directLinks, effectiveByUser] = await Promise.all([
      userIds.length
        ? this.database.db
            .select({
              userId: userRoles.userId,
              m_roles_id: roles.id,
              code: roles.code,
              name: roles.name,
            })
            .from(userRoles)
            .innerJoin(roles, eq(roles.id, userRoles.roleId))
            .where(inArray(userRoles.userId, userIds))
            .orderBy(asc(roles.name))
        : Promise.resolve([]),
      userIds.length
        ? this.database.db
            .select({
              userId: userPermissions.userId,
              permissionId: userPermissions.permissionId,
            })
            .from(userPermissions)
            .where(inArray(userPermissions.userId, userIds))
        : Promise.resolve([]),
      this.loadEffectivePermissions(userIds),
    ]);

    const rolesByUser = new Map<
      number,
      { m_roles_id: number; code: string; name: string }[]
    >();
    for (const link of roleLinks) {
      const list = rolesByUser.get(link.userId) ?? [];
      list.push({
        m_roles_id: link.m_roles_id,
        code: link.code,
        name: link.name,
      });
      rolesByUser.set(link.userId, list);
    }
    const directByUser = new Map<number, number[]>();
    for (const link of directLinks) {
      const list = directByUser.get(link.userId) ?? [];
      list.push(link.permissionId);
      directByUser.set(link.userId, list);
    }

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

  async setUserAccess(
    userId: number,
    dto: SetUserAccessDto,
    actor: AuthenticatedUser,
  ) {
    let previousRoleIds: number[] = [];
    let previousDirectPermissionIds: number[] = [];
    let addedRoleIds: number[] = [];
    let removedRoleIds: number[] = [];
    let addedDirectPermissionIds: number[] = [];
    let removedDirectPermissionIds: number[] = [];

    const user = await this.database.db.transaction(async (tx) => {
      await acquireSuperAdminLock(tx);

      const [lockedUser] = await tx
        .select(USER_ACCESS_COLUMNS)
        .from(users)
        .where(eq(users.id, userId))
        .for('update');
      if (!lockedUser) {
        throw BusinessException.notFound('User not found.');
      }

      const [roleRows, permRows] = await Promise.all([
        dto.roles.length
          ? tx
              .select({
                id: roles.id,
                isActive: roles.isActive,
                isSuperAdmin: roles.isSuperAdmin,
              })
              .from(roles)
              .where(inArray(roles.id, dto.roles))
              .for('share')
          : Promise.resolve([]),
        dto.direct_permissions.length
          ? tx
              .select({ id: permissions.id, isActive: permissions.isActive })
              .from(permissions)
              .where(inArray(permissions.id, dto.direct_permissions))
              .for('share')
          : Promise.resolve([]),
      ]);

      if (roleRows.length !== dto.roles.length) {
        throw BusinessException.validation(
          'roles',
          'One or more roles were not found.',
        );
      }
      if (permRows.length !== dto.direct_permissions.length) {
        throw BusinessException.validation(
          'direct_permissions',
          'One or more permissions were not found.',
        );
      }

      const assignsSuper = roleRows.some((row) => row.isSuperAdmin);

      const [targetIsSuper, actorIsSuper] = await Promise.all([
        this.permissionService.isSuperAdminUser(userId, tx),
        this.permissionService.isSuperAdminUser(actor.id, tx),
      ]);

      if (assignsSuper && !actorIsSuper) {
        throw BusinessException.forbidden(
          'Only super-admins can assign the super-admin role.',
        );
      }
      if (targetIsSuper && !assignsSuper && !actorIsSuper) {
        throw BusinessException.forbidden(
          'Only super-admins can revoke the super-admin role.',
        );
      }
      if (userId === actor.id && targetIsSuper && !assignsSuper) {
        throw BusinessException.conflict(
          'You cannot revoke the super-admin role from your own account.',
        );
      }
      if (targetIsSuper && !assignsSuper) {
        const remaining = await lockAndCountOtherActiveSuperAdmins(
          [userId],
          tx,
        );
        if (remaining === 0) {
          throw BusinessException.conflict(
            'At least one active super-admin user must remain.',
          );
        }
      }

      const existingRoles = await tx
        .select({ roleId: userRoles.roleId })
        .from(userRoles)
        .where(eq(userRoles.userId, userId));
      const existingDirectPermissions = await tx
        .select({ permissionId: userPermissions.permissionId })
        .from(userPermissions)
        .where(eq(userPermissions.userId, userId));

      const existingRoleIds = new Set(existingRoles.map((row) => row.roleId));
      const existingDirectPermissionIds = new Set(
        existingDirectPermissions.map((row) => row.permissionId),
      );
      const wantedRoleIds = new Set(dto.roles);
      const wantedDirectPermissionIds = new Set(dto.direct_permissions);

      if (
        roleRows.some((row) => !row.isActive && !existingRoleIds.has(row.id))
      ) {
        throw BusinessException.validation(
          'roles',
          'Inactive roles cannot be assigned.',
        );
      }
      if (
        permRows.some(
          (row) => !row.isActive && !existingDirectPermissionIds.has(row.id),
        )
      ) {
        throw BusinessException.validation(
          'direct_permissions',
          'Inactive permissions cannot be assigned.',
        );
      }

      addedRoleIds = [...wantedRoleIds].filter(
        (id) => !existingRoleIds.has(id),
      );
      removedRoleIds = [...existingRoleIds].filter(
        (id) => !wantedRoleIds.has(id),
      );
      addedDirectPermissionIds = [...wantedDirectPermissionIds].filter(
        (id) => !existingDirectPermissionIds.has(id),
      );
      removedDirectPermissionIds = [...existingDirectPermissionIds].filter(
        (id) => !wantedDirectPermissionIds.has(id),
      );
      previousRoleIds = [...existingRoleIds].sort((a, b) => a - b);
      previousDirectPermissionIds = [...existingDirectPermissionIds].sort(
        (a, b) => a - b,
      );

      if (removedRoleIds.length > 0) {
        await tx
          .delete(userRoles)
          .where(
            and(
              eq(userRoles.userId, userId),
              inArray(userRoles.roleId, removedRoleIds),
            ),
          );
      }
      if (removedDirectPermissionIds.length > 0) {
        await tx
          .delete(userPermissions)
          .where(
            and(
              eq(userPermissions.userId, userId),
              inArray(userPermissions.permissionId, removedDirectPermissionIds),
            ),
          );
      }

      if (addedRoleIds.length > 0) {
        await tx
          .insert(userRoles)
          .values(
            addedRoleIds.map((roleId) => ({
              userId,
              roleId,
              createdBy: actor.id,
              updatedBy: actor.id,
            })),
          )
          .onConflictDoNothing();
      }
      if (addedDirectPermissionIds.length > 0) {
        await tx
          .insert(userPermissions)
          .values(
            addedDirectPermissionIds.map((permissionId) => ({
              userId,
              permissionId,
              createdBy: actor.id,
              updatedBy: actor.id,
            })),
          )
          .onConflictDoNothing();
      }

      return lockedUser;
    });

    const hasChanges =
      addedRoleIds.length > 0 ||
      removedRoleIds.length > 0 ||
      addedDirectPermissionIds.length > 0 ||
      removedDirectPermissionIds.length > 0;

    if (hasChanges) {
      this.permissionService.invalidate(userId);
      await this.audit.record({
        actorUserId: actor.id,
        action: 'user_access.reconcile',
        entityType: 'user',
        entityId: userId,
        before: {
          roles: previousRoleIds,
          direct_permissions: previousDirectPermissionIds,
        },
        after: {
          roles: [...dto.roles].sort((a, b) => a - b),
          direct_permissions: [...dto.direct_permissions].sort((a, b) => a - b),
          added: {
            roles: addedRoleIds,
            direct_permissions: addedDirectPermissionIds,
          },
          removed: {
            roles: removedRoleIds,
            direct_permissions: removedDirectPermissionIds,
          },
        },
      });
    }

    const [roleLinks, effective] = await Promise.all([
      this.database.db
        .select({ m_roles_id: roles.id, code: roles.code, name: roles.name })
        .from(userRoles)
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(eq(userRoles.userId, userId))
        .orderBy(asc(roles.name)),
      this.permissionService.getEffectivePermissions(userId),
    ]);
    return toUserAccessResponse({
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      isActive: user.isActive,
      roles: roleLinks,
      directPermissionIds: dto.direct_permissions,
      effectivePermissions: effective,
    });
  }
}
