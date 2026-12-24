import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import {
  DatabaseService,
  type DbExecutor,
} from '../../database/database.service.js';
import {
  permissions,
  rolePermissions,
  roles,
  userPermissions,
  userRoles,
  users,
} from '../../database/schema/index.js';

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 5_000;

export interface EffectivePermissions {
  permissions: string[];
  permissionIds: number[];
  isSuperAdmin: boolean;
}

interface CacheEntry extends EffectivePermissions {
  expiresAt: number;
}

@Injectable()
export class PermissionService {
  private readonly cache = new Map<number, CacheEntry>();
  private readonly epochs = new Map<number, number>();

  constructor(private readonly database: DatabaseService) {}

  invalidate(userId: number): void {
    this.cache.delete(userId);
    if (this.epochs.size >= MAX_CACHE_ENTRIES && !this.epochs.has(userId)) {
      const oldestKey = this.epochs.keys().next().value;
      if (oldestKey !== undefined) {
        this.epochs.delete(oldestKey);
      }
    }
    this.epochs.set(userId, (this.epochs.get(userId) ?? 0) + 1);
  }

  private setCache(userId: number, entry: CacheEntry): void {
    const now = Date.now();
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      for (const [key, value] of this.cache) {
        if (value.expiresAt <= now) {
          this.cache.delete(key);
        }
      }
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey !== undefined) {
          this.cache.delete(oldestKey);
        }
      }
    }
    this.cache.set(userId, entry);
  }

  async getEffective(userId: number): Promise<EffectivePermissions> {
    const cached = this.cache.get(userId);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        permissions: cached.permissions,
        permissionIds: cached.permissionIds,
        isSuperAdmin: cached.isSuperAdmin,
      };
    }

    const startEpoch = this.epochs.get(userId) ?? 0;

    const [superAdminRow] = await this.database.db
      .select({ id: roles.id })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(
        sql`${userRoles.userId} = ${userId} and ${roles.isSuperAdmin} = true and ${roles.isActive} = true`,
      )
      .limit(1);

    let result: {
      permissions: string[];
      permissionIds: number[];
      isSuperAdmin: boolean;
    };
    if (superAdminRow) {
      const rows = await this.database.db
        .select({ id: permissions.id, code: permissions.code })
        .from(permissions)
        .where(eq(permissions.isActive, true));
      result = {
        permissions: rows.map((r) => r.code).sort(),
        permissionIds: rows.map((r) => r.id),
        isSuperAdmin: true,
      };
    } else {
      const rows = await this.database.db.execute<{
        permission_id: number;
        permission_code: string;
      }>(sql`
        select distinct permission_id, permission_code
        from v_user_permissions
        where user_id = ${userId}
        order by permission_code
      `);
      result = {
        permissions: rows.rows.map((r) => r.permission_code),
        permissionIds: rows.rows.map((r) => Number(r.permission_id)),
        isSuperAdmin: false,
      };
    }

    if ((this.epochs.get(userId) ?? 0) === startEpoch) {
      this.setCache(userId, {
        permissions: result.permissions,
        permissionIds: result.permissionIds,
        isSuperAdmin: result.isSuperAdmin,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
    }
    return result;
  }

  async getEffectivePermissions(userId: number): Promise<string[]> {
    return (await this.getEffective(userId)).permissions;
  }

  async hasAll(userId: number, required: string[]): Promise<boolean> {
    if (required.length === 0) return true;
    const effective = await this.getEffective(userId);
    if (effective.isSuperAdmin) return true;
    const set = new Set(effective.permissions);
    return required.every((code) => set.has(code));
  }

  async hasAny(userId: number, candidates: string[]): Promise<boolean> {
    if (candidates.length === 0) return true;
    const effective = await this.getEffective(userId);
    if (effective.isSuperAdmin) return true;
    const set = new Set(effective.permissions);
    return candidates.some((code) => set.has(code));
  }

  async isSuperAdminUser(
    userId: number,
    executor: DbExecutor = this.database.db,
  ): Promise<boolean> {
    const [row] = await executor
      .select({ id: roles.id })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(
        sql`${userRoles.userId} = ${userId} and ${roles.isSuperAdmin} = true and ${roles.isActive} = true`,
      )
      .limit(1);
    return Boolean(row);
  }

  async countActiveSuperAdminUsers(
    executor: DbExecutor = this.database.db,
  ): Promise<number> {
    const [row] = await executor
      .select({ count: sql<number>`count(distinct ${users.id})::int` })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(
        sql`${roles.isSuperAdmin} = true and ${roles.isActive} = true and ${users.isActive} = true`,
      );
    return row?.count ?? 0;
  }

  async invalidateUsersWithRole(roleId: number): Promise<void> {
    const rows = await this.database.db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .where(eq(userRoles.roleId, roleId));
    for (const row of rows) {
      this.invalidate(row.userId);
    }
  }

  async invalidateSuperAdmins(): Promise<void> {
    const rows = await this.database.db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(eq(roles.isSuperAdmin, true));
    for (const row of rows) {
      this.invalidate(row.userId);
    }
  }

  async invalidateUsersWithPermission(permissionId: number): Promise<void> {
    const viaRoles = await this.database.db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
      .where(eq(rolePermissions.permissionId, permissionId));
    const direct = await this.database.db
      .select({ userId: userPermissions.userId })
      .from(userPermissions)
      .where(eq(userPermissions.permissionId, permissionId));
    const superAdmins = await this.database.db
      .select({ userId: userRoles.userId })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(eq(roles.isSuperAdmin, true));

    const ids = new Set<number>();
    for (const row of [...viaRoles, ...direct, ...superAdmins]) {
      ids.add(row.userId);
    }
    for (const userId of ids) {
      this.invalidate(userId);
    }
  }
}
