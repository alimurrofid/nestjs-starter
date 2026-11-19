import { Injectable } from '@nestjs/common';
import { and, eq, inArray, ne, notInArray, sql } from 'drizzle-orm';
import { DatabaseService, type Database } from '../../database/database.service.js';
import {
  permissions,
  roles,
  userPermissions,
  userRoles,
  users,
  type UserRow,
} from '../../database/schema/index.js';
import { isUniqueViolation } from '../../common/errors/pg-error.js';
import { BusinessException } from '../../common/errors/business.exception.js';
import {
  runDataTable,
  type DataTableConfig,
  type DataTableQueryDto,
} from '../../common/query/data-table.js';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { toUserResponse, type UserDetail } from '../../common/mappers/user.mapper.js';
import { AuditService } from '../audit/audit.service.js';
import { PermissionService } from '../rbac/permission.service.js';
import { PasswordService } from '../auth/password.service.js';
import { SessionService } from '../auth/session.service.js';
import type { BulkDeleteDto, CreateUserDto, UpdateUserDto } from './users.dto.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Executor = Database | Transaction;

const TABLE_CONFIG: DataTableConfig = {
  searchable: [users.name, users.username, users.email],
  sortable: {
    name: users.name,
    username: users.username,
    email: users.email,
    is_active: users.isActive,
    last_login_at: users.lastLoginAt,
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

function notFound(): BusinessException {
  return new BusinessException({
    status: 404,
    code: 'NOT_FOUND',
    message: 'User tidak ditemukan.',
  });
}

function conflict(field: string, message: string): BusinessException {
  return new BusinessException({
    status: 409,
    code: 'CONFLICT',
    message,
    errors: { [field]: [message] },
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
    if (!row) throw notFound();
    return row;
  }

  private async toDetail(row: UserRow): Promise<UserDetail> {
    const roleRows = await this.database.db
      .select({ id: roles.id, code: roles.code, name: roles.name })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(eq(userRoles.userId, row.id));
    const directRows = await this.database.db
      .select({ id: permissions.id, code: permissions.code, name: permissions.name })
      .from(userPermissions)
      .innerJoin(permissions, eq(permissions.id, userPermissions.permissionId))
      .where(eq(userPermissions.userId, row.id));
    const effective = await this.permissionService.getEffectivePermissions(row.id);
    return {
      ...toUserResponse(row),
      roles: roleRows,
      direct_permissions: directRows,
      effective_permissions: effective,
    };
  }

  async list(query: DataTableQueryDto) {
    const result = await runDataTable<UserRow>({
      db: this.database.db,
      table: users,
      query,
      config: TABLE_CONFIG,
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

  private async assertUnique(username?: string | null, email?: string | null, excludeId?: number) {
    if (username) {
      const conditions = [sql`lower(${users.username}) = ${username}`];
      if (excludeId) conditions.push(ne(users.id, excludeId));
      const [dup] = await this.database.db
        .select({ id: users.id })
        .from(users)
        .where(and(...conditions))
        .limit(1);
      if (dup) throw conflict('username', 'Username sudah digunakan.');
    }
    if (email) {
      const conditions = [sql`lower(${users.email}) = ${email}`];
      if (excludeId) conditions.push(ne(users.id, excludeId));
      const [dup] = await this.database.db
        .select({ id: users.id })
        .from(users)
        .where(and(...conditions))
        .limit(1);
      if (dup) throw conflict('email', 'Email sudah digunakan.');
    }
  }

  private async validateRoleIds(roleIds: number[]): Promise<void> {
    if (roleIds.length === 0) return;
    const rows = await this.database.db
      .select({ id: roles.id, isActive: roles.isActive })
      .from(roles)
      .where(inArray(roles.id, roleIds));
    if (rows.length !== roleIds.length) {
      throw validation('roles', 'Salah satu role tidak ditemukan.');
    }
    if (rows.some((row) => !row.isActive)) {
      throw validation('roles', 'Role nonaktif tidak dapat ditugaskan.');
    }
  }

  private async replaceUserRoles(
    userId: number,
    roleIds: number[],
    actorId: number,
    executor: Transaction,
  ) {
    await executor.delete(userRoles).where(eq(userRoles.userId, userId));
    if (roleIds.length > 0) {
      await executor
        .insert(userRoles)
        .values(roleIds.map((roleId) => ({ userId, roleId, createdBy: actorId })));
    }
  }

  async create(dto: CreateUserDto, actor: AuthenticatedUser): Promise<UserDetail> {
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
            phone: dto.phone || null,
            address: dto.address || null,
            passwordHash,
            isActive: dto.is_active ?? true,
            passwordChangedAt: new Date(),
            createdBy: actor.id,
            updatedBy: actor.id,
          })
          .returning();
        await this.replaceUserRoles(inserted.id, roleIds, actor.id, tx);
        return inserted;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('username', 'Username atau email sudah digunakan.');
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

  private async getSuperAdminRoleIds(): Promise<Set<number>> {
    const rows = await this.database.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.isSuperAdmin, true));
    return new Set(rows.map((row) => row.id));
  }

  private async assertCanAssignRoles(
    actorId: number,
    roleIds: number[],
    targetUserId: number | null,
  ): Promise<void> {
    const superRoleIds = await this.getSuperAdminRoleIds();
    const assignsSuper = roleIds.some((id) => superRoleIds.has(id));
    const actorIsSuper = await this.permissionService.isSuperAdminUser(actorId);

    if (assignsSuper && !actorIsSuper) {
      throw new BusinessException({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Hanya super-admin yang dapat memberikan role super-admin.',
      });
    }

    if (targetUserId === null) return;

    const targetIsSuper = await this.permissionService.isSuperAdminUser(targetUserId);
    if (!targetIsSuper || assignsSuper) return;

    // Revoking super-admin is reserved for super-admins (PRD §6.3).
    if (!actorIsSuper) {
      throw new BusinessException({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Hanya super-admin yang dapat mencabut role super-admin.',
      });
    }
    if (targetUserId === actorId) {
      throw conflict('roles', 'Tidak dapat mencabut role super-admin dari akun sendiri.');
    }

    const remaining = await this.countOtherActiveSuperAdmins(targetUserId);
    if (remaining === 0) {
      throw conflict('roles', 'Harus selalu ada minimal satu user super-admin aktif.');
    }
  }

  private async countOtherActiveSuperAdmins(excludeUserId: number): Promise<number> {
    const [row] = await this.database.db
      .select({ count: sql<number>`count(distinct ${users.id})::int` })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(
        and(
          sql`${roles.isSuperAdmin} = true and ${roles.isActive} = true and ${users.isActive} = true`,
          ne(users.id, excludeUserId),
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

    const hasUpdate =
      dto.name !== undefined ||
      dto.username !== undefined ||
      dto.email !== undefined ||
      dto.phone !== undefined ||
      dto.address !== undefined ||
      dto.is_active !== undefined ||
      dto.password !== undefined ||
      dto.roles !== undefined;
    if (!hasUpdate) {
      throw validation('body', 'Minimal satu field harus diisi.');
    }

    if (isSelf && dto.is_active === false) {
      throw validation('is_active', 'Anda tidak dapat menonaktifkan akun sendiri.');
    }

    const updates: Partial<typeof users.$inferInsert> = { updatedBy: actor.id };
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
    if (dto.phone !== undefined && (dto.phone || null) !== current.phone) {
      updates.phone = dto.phone || null;
      before.phone = current.phone;
      after.phone = updates.phone;
    }
    if (dto.address !== undefined && (dto.address || null) !== current.address) {
      updates.address = dto.address || null;
      before.address = current.address;
      after.address = updates.address;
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

    // deactivating a super-admin user must keep at least one active super-admin
    if (updates.isActive === false) {
      const targetIsSuper = await this.permissionService.isSuperAdminUser(id);
      if (targetIsSuper && (await this.countOtherActiveSuperAdmins(id)) === 0) {
        throw conflict('is_active', 'Tidak dapat menonaktifkan super-admin aktif terakhir.');
      }
    }

    if (dto.roles !== undefined) {
      await this.validateRoleIds(dto.roles);
      await this.assertCanAssignRoles(actor.id, dto.roles, id);
    }

    let row = current;
    try {
      row = await this.database.db.transaction(async (tx) => {
        let updated = current;
        if (Object.keys(updates).length > 1) {
          [updated] = await tx
            .update(users)
            .set(updates)
            .where(eq(users.id, id))
            .returning();
        }
        if (dto.roles !== undefined) {
          await this.replaceUserRoles(id, dto.roles, actor.id, tx);
        }
        return updated;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict('username', 'Username atau email sudah digunakan.');
      }
      throw error;
    }

    if (passwordChanged) {
      await this.sessions.revokeAllForUser(id);
    }
    if (updates.isActive === false) {
      await this.sessions.revokeAllForUser(id);
    }
    this.permissionService.invalidate(id);

    if (Object.keys(before).length > 0 || dto.roles !== undefined || passwordChanged) {
      await this.audit.record({
        actorUserId: actor.id,
        action: 'user.update',
        entityType: 'user',
        entityId: id,
        before,
        after: { ...after, ...(dto.roles !== undefined ? { roles: dto.roles } : {}), password_changed: passwordChanged || undefined },
      });
    }

    return this.toDetail(row);
  }

  async assertDeletable(
    ids: number[],
    actor: AuthenticatedUser,
    executor: Executor = this.database.db,
  ): Promise<void> {
    if (ids.includes(actor.id)) {
      throw conflict('ids', 'Anda tidak dapat menghapus akun sendiri.');
    }
    const superUsers = await executor
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(
        and(
          sql`${roles.isSuperAdmin} = true and ${roles.isActive} = true and ${users.isActive} = true`,
          inArray(users.id, ids),
        ),
      );
    const superIds = new Set(superUsers.map((row) => row.userId));
    if (superIds.size === 0) return;

    // Lock every active super-admin so concurrent deletions or role changes
    // cannot invalidate the "at least one active super-admin" check.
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
      .for('update');

    const [remaining] = await executor
      .select({ count: sql<number>`count(distinct ${users.id})::int` })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(
        and(
          sql`${roles.isSuperAdmin} = true and ${roles.isActive} = true and ${users.isActive} = true`,
          notInArray(users.id, [...superIds]),
        ),
      );
    if ((remaining?.count ?? 0) === 0) {
      throw conflict('ids', 'Tidak dapat menghapus seluruh user super-admin aktif.');
    }
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    if (id === actor.id) {
      throw conflict('id', 'Anda tidak dapat menghapus akun sendiri.');
    }
    const current = await this.findRow(id);
    await this.assertDeletable([id], actor);
    await this.sessions.revokeAllForUser(id);
    await this.database.db.delete(users).where(eq(users.id, id));
    this.permissionService.invalidate(id);
    await this.audit.record({
      actorUserId: actor.id,
      action: 'user.delete',
      entityType: 'user',
      entityId: id,
      before: { username: current.username },
    });
  }

  async bulkDelete(dto: BulkDeleteDto, actor: AuthenticatedUser) {
    const deleted = await this.database.db.transaction(async (tx) => {
      const locked = await tx
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.id, dto.ids))
        .for('update');
      const existingIds = locked.map((row) => row.id);
      if (existingIds.length === 0) return [];

      await this.assertDeletable(existingIds, actor, tx);
      for (const id of existingIds) {
        await this.sessions.revokeAllForUser(id, undefined, tx);
      }
      return tx
        .delete(users)
        .where(inArray(users.id, existingIds))
        .returning({ id: users.id });
    });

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
