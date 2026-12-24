import { and, asc, eq, sql } from 'drizzle-orm';
import type { DbExecutor } from '../../database/database.service.js';
import { roles, userRoles, users } from '../../database/schema/index.js';

/**
 * Serializes super-admin demotion, deactivation, and deletion mutations inside
 * the current transaction so concurrent transactions cannot deadlock or remove
 * the last active super-admin. Always call before locking target user rows.
 */
export async function acquireSuperAdminLock(
  executor: DbExecutor,
): Promise<void> {
  await executor.execute(
    sql`select pg_advisory_xact_lock(hashtextextended('rbac:super-admin', 0))`,
  );
}

/**
 * Acquires the super-admin transaction lock, row-locks active super-admin users
 * in deterministic ID order, and returns how many remain outside `excludeUserIds`.
 */
export async function lockAndCountOtherActiveSuperAdmins(
  excludeUserIds: number[],
  executor: DbExecutor,
): Promise<number> {
  await acquireSuperAdminLock(executor);

  const rows = await executor
    .select({ id: users.id })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(
      and(
        eq(users.isActive, true),
        eq(roles.isSuperAdmin, true),
        eq(roles.isActive, true),
      ),
    )
    .orderBy(asc(users.id))
    .for('update', { of: users });

  const excluded = new Set(excludeUserIds);
  return new Set(rows.map((row) => row.id).filter((id) => !excluded.has(id)))
    .size;
}
