import { Injectable } from '@nestjs/common';
import { and, eq, inArray, ne, notInArray, sql } from 'drizzle-orm';
import {
  DatabaseService,
  type DbExecutor,
  type DbTransaction,
} from '../../database/database.service.js';
import {
  permissions,
  roles,
  userPermissions,
  userRoles,
  users,
  type UserRow,
} from '../../database/schema/index.js';
import {
  isUniqueViolation,
  pgErrorConstraint,
} from '../../common/errors/pg-error.js';
import { BusinessException } from '../../common/errors/business.exception.js';
import {
  runDataTable,
  type DataTableConfig,
  type DataTableQueryDto,
} from '../../common/query/data-table.js';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import type { BulkDeleteDto } from '../../common/dto/bulk-delete.dto.js';
import { hasDefinedFields, trimNullable } from '../../common/utils/dto.js';
import {
  toUserDetail,
  toUserResponse,
  type PublicUserRow,
  type UserDetail,
} from '../../common/mappers/user.mapper.js';
import { AuditService } from '../audit/audit.service.js';
import { PermissionService } from '../rbac/permission.service.js';
import { PasswordService } from '../auth/password.service.js';
import { SessionService } from '../auth/session.service.js';
import type { CreateUserDto, UpdateUserDto } from './users.dto.js';

const USER_LIST_COLUMNS = {
  id: users.id,
  name: users.name,
  username: users.username,
  email: users.email,
  phone: users.phone,
  address: users.address,
  isActive: users.isActive,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

const TABLE_CONFIG: DataTableConfig = {
  searchable: [users.name, users.username, users.email, users.phone],
  sortable: {
    name: users.name,
    username: users.username,
    email: users.email,
    phone: users.phone,
    is_active: users.isActive,
    last_login_at: users.lastLoginAt,
    created_at: users.createdAt,
  },
  filterable: {
    name: users.name,
    username: users.username,
    email: users.email,
    phone: users.phone,
    is_active: users.isActive,
    last_login_at: users.lastLoginAt,
    created_at: users.createdAt,
  },
  defaultSort: 'created_at',
  defaultDir: 'desc',
  tieBreaker: users.id,
};

function uniqueUserConflict(error: unknown): BusinessException {
  const constraint = pgErrorConstraint(error) ?? '';
  if (constraint.toLowerCase().includes('email')) {
    return BusinessException.conflict('Email sudah digunakan.', 'email');
  }
  return BusinessException.conflict('Username sudah digunakan.', 'username');
}

@Injectable()
export class UsersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly permissionService: PermissionService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
  ) {}

  private async findRow(id: number): Promise<UserRow> {
    const [row] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!row) throw BusinessException.notFound('User tidak ditemukan.');
    return row;
  }

  private async toDetail(row: PublicUserRow): Promise<UserDetail> {
    const [roleRows, directRows, effective] = await Promise.all([
      this.database.db
        .select({ m_roles_id: roles.id, code: roles.code, name: roles.name })
        .from(userRoles)
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(eq(userRoles.userId, row.id)),
      this.database.db
        .select({
          m_permissions_id: permissions.id,
          code: permissions.code,
          name: permissions.name,
        })
        .from(userPermissions)
        .innerJoin(
          permissions,
          eq(permissions.id, userPermissions.permissionId),
        )
        .where(eq(userPermissions.userId, row.id)),
      this.permissionService.getEffectivePermissions(row.id),
    ]);
    return toUserDetail(row, roleRows, directRows, effective);
  }

  async list(query: DataTableQueryDto) {
    const result = await runDataTable<PublicUserRow>({
      db: this.database.db,
      table: users,
      query,
      config: TABLE_CONFIG,
      columns: USER_LIST_COLUMNS,
    });
    return {
      rows: result.rows.map(toUserResponse),
      total: result.total,
      page: result.page,
      perPage: result.perPage,
    };
  }

  async findById(id: number): Promise<UserDetail> {
    return this.toDetail(await this.findRow(id));
  }

  private async assertUnique(
    username?: string | null,
    email?: string | null,
    excludeId?: number,
  ) {
    if (username) {
      const conditions = [sql`lower(${users.username}) = ${username}`];
      if (excludeId) conditions.push(ne(users.id, excludeId));
      const [dup] = await this.database.db
        .select({ id: users.id })
        .from(users)
        .where(and(...conditions))
        .limit(1);
      if (dup) {
        throw BusinessException.conflict(
          'Username sudah digunakan.',
          'username',
        );
      }
    }
    if (email) {
      const conditions = [sql`lower(${users.email}) = ${email}`];
      if (excludeId) conditions.push(ne(users.id, excludeId));
      const [dup] = await this.database.db
        .select({ id: users.id })
        .from(users)
        .where(and(...conditions))
        .limit(1);
      if (dup) {
        throw BusinessException.conflict('Email sudah digunakan.', 'email');
      }
    }
  }

  private async validateRoleIds(roleIds: number[]): Promise<void> {
    if (roleIds.length === 0) return;
    const rows = await this.database.db
      .select({ id: roles.id, isActive: roles.isActive })
      .from(roles)
      .where(inArray(roles.id, roleIds));
    if (rows.length !== roleIds.length) {
      throw BusinessException.validation(
        'roles',
        'Salah satu role tidak ditemukan.',
      );
    }
    if (rows.some((row) => !row.isActive)) {
      throw BusinessException.validation(
        'roles',
        'Role nonaktif tidak dapat ditugaskan.',
      );
    }
  }

  private async syncUserRoles(
    userId: number,
    roleIds: number[],
    actorId: number,
    executor: DbTransaction,
  ): Promise<{
    before: number[];
    after: number[];
    added: number[];
    removed: number[];
  }> {
    await executor
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for('update');

    const existing = await executor
      .select({ roleId: userRoles.roleId })
      .from(userRoles)
      .where(eq(userRoles.userId, userId));

    const existingIds = new Set(existing.map((row) => row.roleId));
    const wantedIds = new Set(roleIds);
    const added = [...wantedIds].filter((id) => !existingIds.has(id));
    const removed = [...existingIds].filter((id) => !wantedIds.has(id));

    if (removed.length > 0) {
      await executor
        .delete(userRoles)
        .where(
          and(
            eq(userRoles.userId, userId),
            inArray(userRoles.roleId, removed),
          ),
        );
    }
    if (added.length > 0) {
      await executor
        .insert(userRoles)
        .values(
          added.map((roleId) => ({
            userId,
            roleId,
            createdBy: actorId,
            updatedBy: actorId,
          })),
        )
        .onConflictDoNothing();
    }

    return {
      before: [...existingIds].sort((a, b) => a - b),
      after: [...wantedIds].sort((a, b) => a - b),
      added,
      removed,
    };
  }

  async create(
    dto: CreateUserDto,
    actor: AuthenticatedUser,
  ): Promise<UserDetail> {
    const username = dto.username.trim().toLowerCase();
    const email = dto.email?.trim().toLowerCase() || null;
    await this.assertUnique(username, email);

    let roleIds: number[];
    if (dto.roles === undefined) {
      const [fallback] = await this.database.db
        .select({ id: roles.id })
        .from(roles)
        .where(eq(roles.code, 'user'))
        .limit(1);
      roleIds = fallback ? [fallback.id] : [];
    } else {
      roleIds = dto.roles;
    }
    await this.validateRoleIds(roleIds);
    await this.assertCanAssignRoles(actor.id, roleIds, null);

    const passwordHash = await this.passwords.hash(dto.password);

    let row: UserRow;
    try {
      row = await this.database.db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(users)
          .values({
            name: dto.name,
            username,
            email,
            phone: trimNullable(dto.phone) ?? null,
            address: trimNullable(dto.address) ?? null,
            passwordHash,
            isActive: dto.is_active ?? true,
            passwordChangedAt: new Date(),
            createdBy: actor.id,
            updatedBy: actor.id,
          })
          .returning();
        await this.syncUserRoles(inserted.id, roleIds, actor.id, tx);
        return inserted;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw uniqueUserConflict(error);
      }
      throw error;
    }

    this.permissionService.invalidate(row.id);
    await this.audit.record({
      actorUserId: actor.id,
      action: 'user.create',
      entityType: 'user',
      entityId: row.id,
      after: { username, roles: roleIds },
    });
    return this.toDetail(row);
  }

  private async getSuperAdminRoleIds(
    executor: DbExecutor = this.database.db,
  ): Promise<Set<number>> {
    const rows = await executor
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.isSuperAdmin, true));
    return new Set(rows.map((row) => row.id));
  }

  private async assertCanAssignRoles(
    actorId: number,
    roleIds: number[],
    targetUserId: number | null,
    executor: DbExecutor = this.database.db,
  ): Promise<void> {
    const superRoleIds = await this.getSuperAdminRoleIds(executor);
    const assignsSuper = roleIds.some((id) => superRoleIds.has(id));
    const actorIsSuper = await this.permissionService.isSuperAdminUser(
      actorId,
      executor,
    );

    if (assignsSuper && !actorIsSuper) {
      throw BusinessException.forbidden(
        'Hanya super-admin yang dapat memberikan role super-admin.',
      );
    }

    if (targetUserId === null) return;

    const targetIsSuper = await this.permissionService.isSuperAdminUser(
      targetUserId,
      executor,
    );
    if (!targetIsSuper || assignsSuper) return;

    if (!actorIsSuper) {
      throw BusinessException.forbidden(
        'Hanya super-admin yang dapat mencabut role super-admin.',
      );
    }
    if (targetUserId === actorId) {
      throw BusinessException.conflict(
        'Tidak dapat mencabut role super-admin dari akun sendiri.',
        'roles',
      );
    }

    const remaining = await this.lockAndCountOtherActiveSuperAdmins(
      [targetUserId],
      executor,
    );
    if (remaining === 0) {
      throw BusinessException.conflict(
        'Harus selalu ada minimal satu user super-admin aktif.',
        'roles',
      );
    }
  }

  private async lockAndCountOtherActiveSuperAdmins(
    excludeUserIds: number[],
    executor: DbExecutor,
  ): Promise<number> {
    await executor
      .select({ id: users.id })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(
        and(
          sql`${roles.isSuperAdmin} = true and ${roles.isActive} = true`,
          eq(users.isActive, true),
        ),
      )
      .for('update', { of: users });

    const [row] = await executor
      .select({ count: sql<number>`count(distinct ${users.id})::int` })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(
        and(
          sql`${roles.isSuperAdmin} = true and ${roles.isActive} = true and ${users.isActive} = true`,
          notInArray(users.id, excludeUserIds),
        ),
      );
    return row?.count ?? 0;
  }

  async update(
    id: number,
    dto: UpdateUserDto,
    actor: AuthenticatedUser,
  ): Promise<UserDetail> {
    const current = await this.findRow(id);
    const isSelf = id === actor.id;

    if (!hasDefinedFields(dto)) {
      throw BusinessException.validation(
        'body',
        'Minimal satu field harus diisi.',
      );
    }

    const targetIsSuper = await this.permissionService.isSuperAdminUser(id);
    const actorIsSuper = await this.permissionService.isSuperAdminUser(
      actor.id,
    );
    if (targetIsSuper && !actorIsSuper) {
      throw BusinessException.forbidden(
        'Hanya super-admin yang dapat mengubah akun super-admin.',
      );
    }

    if (isSelf && dto.is_active === false) {
      throw BusinessException.validation(
        'is_active',
        'Anda tidak dapat menonaktifkan akun sendiri.',
      );
    }

    const updates: Partial<typeof users.$inferInsert> = {
      updatedBy: actor.id,
    };
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};

    if (dto.name !== undefined && dto.name !== current.name) {
      updates.name = dto.name;
      before.name = current.name;
      after.name = dto.name;
    }
    if (dto.username !== undefined) {
      const username = dto.username.trim().toLowerCase();
      if (username !== current.username) {
        await this.assertUnique(username, null, id);
        updates.username = username;
        before.username = current.username;
        after.username = username;
      }
    }
    if (dto.email !== undefined) {
      const email = dto.email?.trim().toLowerCase() || null;
      if (email !== current.email) {
        await this.assertUnique(null, email, id);
        updates.email = email;
        before.email = current.email;
        after.email = email;
      }
    }
    if (dto.phone !== undefined) {
      const phone = trimNullable(dto.phone) ?? null;
      if (phone !== current.phone) {
        updates.phone = phone;
        before.phone = current.phone;
        after.phone = phone;
      }
    }
    if (dto.address !== undefined) {
      const address = trimNullable(dto.address) ?? null;
      if (address !== current.address) {
        updates.address = address;
        before.address = current.address;
        after.address = address;
      }
    }
    if (dto.is_active !== undefined && dto.is_active !== current.isActive) {
      updates.isActive = dto.is_active;
      before.is_active = current.isActive;
      after.is_active = dto.is_active;
    }

    let passwordChanged = false;
    if (dto.password !== undefined) {
      updates.passwordHash = await this.passwords.hash(dto.password);
      updates.passwordChangedAt = new Date();
      passwordChanged = true;
    }

    if (dto.roles !== undefined) {
      await this.validateRoleIds(dto.roles);
    }

    const roleChangesRef: {
      value: {
        before: number[];
        after: number[];
        added: number[];
        removed: number[];
      } | null;
    } = { value: null };

    let row = current;
    try {
      row = await this.database.db.transaction(async (tx) => {
        if (updates.isActive === false && targetIsSuper) {
          const remaining = await this.lockAndCountOtherActiveSuperAdmins(
            [id],
            tx,
          );
          if (remaining === 0) {
            throw BusinessException.conflict(
              'Tidak dapat menonaktifkan super-admin aktif terakhir.',
              'is_active',
            );
          }
        }
        if (dto.roles !== undefined) {
          await this.assertCanAssignRoles(actor.id, dto.roles, id, tx);
        }

        let updated = current;
        if (Object.keys(updates).length > 1) {
          [updated] = await tx
            .update(users)
            .set(updates)
            .where(eq(users.id, id))
            .returning();
          if (!updated) {
            throw BusinessException.notFound('User tidak ditemukan.');
          }
        }
        if (dto.roles !== undefined) {
          roleChangesRef.value = await this.syncUserRoles(
            id,
            dto.roles,
            actor.id,
            tx,
          );
        }
        if (passwordChanged || updates.isActive === false) {
          await this.sessions.revokeAllForUser(id, undefined, tx);
        }
        return updated;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw uniqueUserConflict(error);
      }
      throw error;
    }

    this.permissionService.invalidate(id);

    const roleChanges = roleChangesRef.value;
    const rolesChanged = Boolean(
      roleChanges &&
        (roleChanges.added.length > 0 || roleChanges.removed.length > 0),
    );

    if (Object.keys(before).length > 0 || rolesChanged || passwordChanged) {
      await this.audit.record({
        actorUserId: actor.id,
        action: 'user.update',
        entityType: 'user',
        entityId: id,
        before: {
          ...before,
          ...(roleChanges && rolesChanged ? { roles: roleChanges.before } : {}),
        },
        after: {
          ...after,
          ...(roleChanges && rolesChanged
            ? {
                roles: roleChanges.after,
                roles_added: roleChanges.added,
                roles_removed: roleChanges.removed,
              }
            : {}),
          password_changed: passwordChanged || undefined,
        },
      });
    }

    return this.toDetail(row);
  }

  async assertDeletable(
    ids: number[],
    actor: AuthenticatedUser,
    executor: DbExecutor = this.database.db,
  ): Promise<void> {
    if (ids.includes(actor.id)) {
      throw BusinessException.conflict(
        'Anda tidak dapat menghapus akun sendiri.',
        'ids',
      );
    }

    const superRoleUsers = await executor
      .select({
        userId: userRoles.userId,
        userIsActive: users.isActive,
      })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(
        and(
          sql`${roles.isSuperAdmin} = true and ${roles.isActive} = true`,
          inArray(users.id, ids),
        ),
      );
    if (superRoleUsers.length === 0) return;

    const actorIsSuper = await this.permissionService.isSuperAdminUser(
      actor.id,
      executor,
    );
    if (!actorIsSuper) {
      throw BusinessException.forbidden(
        'Hanya super-admin yang dapat menghapus akun super-admin.',
      );
    }

    const activeSuperIds = new Set(
      superRoleUsers.filter((row) => row.userIsActive).map((row) => row.userId),
    );
    if (activeSuperIds.size === 0) return;

    const remaining = await this.lockAndCountOtherActiveSuperAdmins(
      [...activeSuperIds],
      executor,
    );
    if (remaining === 0) {
      throw BusinessException.conflict(
        'Tidak dapat menghapus seluruh user super-admin aktif.',
        'ids',
      );
    }
  }

  private async deleteUsersInTx(
    ids: number[],
    actor: AuthenticatedUser,
    tx: DbTransaction,
  ): Promise<{ id: number; username: string }[]> {
    const locked = await tx
      .select({ id: users.id, username: users.username })
      .from(users)
      .where(inArray(users.id, ids))
      .for('update');
    const existingIds = locked.map((row) => row.id);
    if (existingIds.length === 0) return [];

    await this.assertDeletable(existingIds, actor, tx);
    for (const userId of existingIds) {
      await this.sessions.revokeAllForUser(userId, undefined, tx);
    }
    await tx.delete(users).where(inArray(users.id, existingIds));
    return locked;
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    if (id === actor.id) {
      throw BusinessException.conflict(
        'Anda tidak dapat menghapus akun sendiri.',
        'id',
      );
    }
    const deleted = await this.database.db.transaction(async (tx) => {
      const rows = await this.deleteUsersInTx([id], actor, tx);
      if (rows.length === 0) {
        throw BusinessException.notFound('User tidak ditemukan.');
      }
      return rows[0];
    });
    this.permissionService.invalidate(id);
    await this.audit.record({
      actorUserId: actor.id,
      action: 'user.delete',
      entityType: 'user',
      entityId: id,
      before: { username: deleted.username },
    });
  }

  async bulkDelete(dto: BulkDeleteDto, actor: AuthenticatedUser) {
    const deleted = await this.database.db.transaction((tx) =>
      this.deleteUsersInTx(dto.ids, actor, tx),
    );

    for (const row of deleted) {
      this.permissionService.invalidate(row.id);
    }
    if (deleted.length > 0) {
      await this.audit.record({
        actorUserId: actor.id,
        action: 'user.bulk_delete',
        entityType: 'user',
        entityId: null,
        after: { ids: deleted.map((row) => row.id) },
      });
    }
    return { deleted: deleted.length };
  }
}
