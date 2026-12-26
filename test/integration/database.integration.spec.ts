import { join } from 'node:path';
import { JwtService } from '@nestjs/jwt';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pgErrorCode } from '../../src/common/errors/pg-error.js';
import type { DatabaseService } from '../../src/database/database.service.js';
import * as schema from '../../src/database/schema/index.js';
import { AuditService } from '../../src/modules/audit/audit.service.js';
import { AuthService } from '../../src/modules/auth/auth.service.js';
import type { CsrfService } from '../../src/modules/auth/csrf.service.js';
import type { PasswordService } from '../../src/modules/auth/password.service.js';
import { SessionService } from '../../src/modules/auth/session.service.js';
import { TokenService } from '../../src/modules/auth/token.service.js';
import { MenusService } from '../../src/modules/menus/menus.service.js';
import { ProductsService } from '../../src/modules/products/products.service.js';
import { MenuService } from '../../src/modules/rbac/menu.service.js';
import { PermissionService } from '../../src/modules/rbac/permission.service.js';
import { UsersService } from '../../src/modules/users/users.service.js';
import type { Request, Response } from 'express';

interface IdRow extends Record<string, unknown> {
  id: number | string;
}

interface CodeRow extends Record<string, unknown> {
  permission_code: string;
}

let container: StartedPostgreSqlContainer | undefined;
let pool: Pool | undefined;
let db: NodePgDatabase<typeof schema>;
let fakeDatabase: DatabaseService;
let menuService: MenuService;
let menusService: MenusService;
let sessions: SessionService;

const migrationsFolder = join(
  import.meta.dirname,
  '..',
  '..',
  'src',
  'database',
  'migrations',
);

async function insertUser(username: string): Promise<number> {
  const result = await db.execute<IdRow>(sql`
    insert into m_users (name, username, password_hash)
    values (${`User ${username}`}, ${username}, 'x')
    returning m_users_id as id
  `);
  return Number(result.rows[0]!.id);
}

async function insertPermission(
  code: string,
  groupName = 'test',
): Promise<number> {
  const result = await db.execute<IdRow>(sql`
    insert into m_permissions (code, name, group_name)
    values (${code}, ${code}, ${groupName})
    returning m_permissions_id as id
  `);
  return Number(result.rows[0]!.id);
}

async function insertRole(code: string, isSuperAdmin = false): Promise<number> {
  const result = await db.execute<IdRow>(sql`
    insert into m_roles (code, name, is_super_admin)
    values (${code}, ${code}, ${isSuperAdmin})
    returning m_roles_id as id
  `);
  return Number(result.rows[0]!.id);
}

async function insertMenu(input: {
  code: string;
  name?: string;
  url?: string | null;
  parentId?: number | null;
  permissionId?: number;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<number> {
  const permissionId =
    input.permissionId ??
    (await insertPermission(
      `menu.perm.${input.code}.${Date.now()}.${Math.round(Math.random() * 1_000_000)}`,
    ));
  const result = await db.execute<IdRow>(sql`
    insert into m_menus (code, name, url, parent_id, permission_id, sort_order, is_active)
    values (
      ${input.code},
      ${input.name ?? input.code},
      ${input.url ?? null},
      ${input.parentId ?? null},
      ${permissionId},
      ${input.sortOrder ?? 0},
      ${input.isActive ?? true}
    )
    returning m_menus_id as id
  `);
  return Number(result.rows[0]!.id);
}

describe('PostgreSQL integration', () => {
  beforeAll(async () => {
    const externalUrl = process.env.TEST_DATABASE_URL;
    if (externalUrl) {
      pool = new Pool({ connectionString: externalUrl });
    } else {
      container = await new PostgreSqlContainer('postgres:19-alpine').start();
      pool = new Pool({ connectionString: container.getConnectionUri() });
    }
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder });

    fakeDatabase = { db } as unknown as DatabaseService;
    const permissionService = {
      getEffective: vi.fn(),
    } as unknown as PermissionService;
    menuService = new MenuService(fakeDatabase, permissionService);
    menusService = new MenusService(
      fakeDatabase,
      { record: vi.fn() } as unknown as AuditService,
      menuService,
    );
    sessions = new SessionService(
      fakeDatabase,
      new TokenService(new JwtService()),
      new AuditService(),
    );
  });

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  it('applies migrations and calculates effective permissions from the view', async () => {
    const userId = await insertUser('ViewUser');
    const roleId = await insertRole('view-role');
    const rolePermissionId = await insertPermission('view.role');
    const directPermissionId = await insertPermission('view.direct');

    await db.execute(sql`
      insert into r_user_roles (user_id, role_id) values (${userId}, ${roleId})
    `);
    await db.execute(sql`
      insert into r_role_permissions (role_id, permission_id)
      values (${roleId}, ${rolePermissionId})
    `);
    await db.execute(sql`
      insert into r_user_permissions (user_id, permission_id)
      values (${userId}, ${directPermissionId})
    `);

    const result = await db.execute<CodeRow>(sql`
      select permission_code
      from v_user_permissions
      where user_id = ${userId}
      order by permission_code
    `);
    expect(result.rows.map((row) => row.permission_code)).toEqual([
      'view.direct',
      'view.role',
    ]);
  });

  it('creates pivot rows with stable ids and audit columns', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const userId = await insertUser(`pivotuser-${suffix}`);
    const roleId = await insertRole(`pivot-role-${suffix}`);

    const inserted = await db.execute<{
      id: number | string;
      updated_at: Date | string | null;
    }>(sql`
      insert into r_user_roles (user_id, role_id)
      values (${userId}, ${roleId})
      returning r_user_roles_id as id, updated_at
    `);
    const row = inserted.rows[0];
    expect(Number(row?.id)).toBeGreaterThan(0);
    expect(row?.updated_at).toBeNull();

    let duplicateCode: string | undefined;
    try {
      await db.execute(sql`
        insert into r_user_roles (user_id, role_id)
        values (${userId}, ${roleId})
      `);
    } catch (error) {
      duplicateCode = pgErrorCode(error);
    }
    expect(duplicateCode).toBe('23505');
  });

  it('enforces case-insensitive usernames and frees them after hard delete', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const firstId = await insertUser(`CaseUser-${suffix}`);

    try {
      await insertUser(`caseuser-${suffix}`);
      throw new Error('Expected a unique violation');
    } catch (error) {
      expect(pgErrorCode(error)).toBe('23505');
    }

    await db.execute(sql`delete from m_users where m_users_id = ${firstId}`);
    const recreatedId = await insertUser(`caseuser-${suffix}`);
    expect(recreatedId).toBeGreaterThan(0);
  });

  it('rotates refresh sessions and revokes the family on reuse', async () => {
    const userId = await insertUser(`SessionUser-${Date.now()}`);
    const created = await sessions.createSession(userId, false);

    const rotated = await sessions.rotateSession(created.refreshToken);
    expect(rotated.next.sessionId).not.toBe(created.sessionId);
    expect(rotated.session.revokedAt).not.toBeNull();

    await expect(
      sessions.rotateSession(created.refreshToken),
    ).rejects.toMatchObject({
      status: 401,
      code: 'TOKEN_REVOKED',
    });

    const familySession = await sessions.findById(rotated.next.sessionId);
    expect(familySession?.revokedAt).not.toBeNull();
  });

  it('revokes the rotated session family referenced by a logout cookie', async () => {
    const userId = await insertUser(`LogoutUser-${Date.now()}`);
    const created = await sessions.createSession(userId, false);
    const rotated = await sessions.rotateSession(created.refreshToken);

    const revoked = await sessions.revokeSessionsForLogout({
      refreshToken: created.refreshToken,
    });

    expect(revoked.sessionIds).toContain(rotated.next.sessionId);
    await expect(
      sessions.findById(rotated.next.sessionId),
    ).resolves.toMatchObject({
      revokedAt: expect.any(Date),
    });
  });

  it('revokes every session in the family when logout races with refresh', async () => {
    const userId = await insertUser(`RaceLogoutUser-${Date.now()}`);
    const created = await sessions.createSession(userId, false);

    await Promise.allSettled([
      sessions.rotateSession(created.refreshToken),
      sessions.revokeSessionsForLogout({ sessionId: created.sessionId }),
    ]);

    const rows = await db.execute<{ revoked_at: Date | string | null }>(sql`
      select revoked_at
      from m_user_sessions
      where family_id = (
        select family_id from m_user_sessions
        where m_user_sessions_id = ${created.sessionId}
      )
    `);
    expect(rows.rows.length).toBeGreaterThan(0);
    expect(rows.rows.every((row) => row.revoked_at !== null)).toBe(true);
  });

  it('preserves unchanged inactive role assignments when updating a user', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const actorId = await insertUser(`RoleEditor-${suffix}`);
    const targetId = await insertUser(`RoleTarget-${suffix}`);
    const roleId = await insertRole(`legacy-role-${suffix}`);
    await db.execute(sql`
      update m_roles set is_active = false where m_roles_id = ${roleId}
    `);
    await db.execute(sql`
      insert into r_user_roles (user_id, role_id) values (${targetId}, ${roleId})
    `);

    const permissionService = {
      isSuperAdminUser: vi.fn().mockResolvedValue(false),
      getEffectivePermissions: vi.fn().mockResolvedValue([]),
      invalidate: vi.fn(),
    } as unknown as PermissionService;
    const usersService = new UsersService(
      fakeDatabase,
      { record: vi.fn() } as unknown as AuditService,
      permissionService,
      {} as PasswordService,
      sessions,
    );

    const updated = await usersService.update(
      targetId,
      { roles: [roleId] },
      {
        id: actorId,
        username: `editor-${suffix}`,
        name: 'Editor',
        sessionId: 's',
      },
    );
    expect(updated.roles.map((role) => role.m_roles_id)).toContain(roleId);

    const freshId = await insertUser(`RoleNewTarget-${suffix}`);
    await expect(
      usersService.update(
        freshId,
        { roles: [roleId] },
        {
          id: actorId,
          username: `editor-${suffix}`,
          name: 'Editor',
          sessionId: 's',
        },
      ),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
  });

  it('deletes expired sessions during cleanup', async () => {
    const userId = await insertUser(`CleanupUser-${Date.now()}`);
    const created = await sessions.createSession(userId, false);

    await db.execute(sql`
      update m_user_sessions
      set expires_at = now() - interval '1 day'
      where m_user_sessions_id = ${created.sessionId}
    `);

    const deleted = await sessions.deleteExpiredSessions();
    expect(deleted).toBeGreaterThanOrEqual(1);
    await expect(sessions.findById(created.sessionId)).resolves.toBeUndefined();
  });

  it('builds the menu tree with ancestors and excludes inactive subtrees', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const dashboardPermission = await insertPermission(
      `menu.dashboard.view.${suffix}`,
    );
    const parentPermission = await insertPermission(
      `menu.parent.view.${suffix}`,
    );
    const userId = await insertUser(`menuuser-${suffix}`);
    const roleId = await insertRole(`menu-role-${suffix}`);

    await db.execute(sql`
      insert into r_user_roles (user_id, role_id)
      values (${userId}, ${roleId})
    `);
    await db.execute(sql`
      insert into r_role_permissions (role_id, permission_id)
      values (${roleId}, ${dashboardPermission})
    `);

    const parentId = await insertMenu({
      code: `menu-parent-${suffix}`,
      permissionId: parentPermission,
      sortOrder: 1,
    });
    const childId = await insertMenu({
      code: `menu-child-${suffix}`,
      url: `/menu-child-${suffix}`,
      parentId,
      permissionId: dashboardPermission,
      sortOrder: 1,
    });
    const inactiveParentId = await insertMenu({
      code: `menu-inactive-parent-${suffix}`,
      isActive: false,
      sortOrder: 2,
    });
    await insertMenu({
      code: `menu-inactive-child-${suffix}`,
      url: `/inactive-child-${suffix}`,
      parentId: inactiveParentId,
      permissionId: dashboardPermission,
      sortOrder: 1,
    });

    const permissionService = {
      getEffective: vi.fn().mockResolvedValue({
        permissions: ['menu.dashboard.view'],
        permissionIds: [dashboardPermission],
        isSuperAdmin: false,
      }),
    } as unknown as PermissionService;
    const service = new MenuService(fakeDatabase, permissionService);

    const userTree = await service.treeForUser(userId);
    const userFlat = JSON.stringify(userTree);
    expect(userFlat).toContain(`menu-parent-${suffix}`);
    expect(userFlat).toContain(`menu-child-${suffix}`);
    expect(userFlat).not.toContain('menu-inactive');
    expect(childId).toBeGreaterThan(0);

    const activeAdminTree = await service.treeForAdmin(false);
    expect(JSON.stringify(activeAdminTree)).not.toContain('menu-inactive');

    const allAdminTree = await service.treeForAdmin(true);
    expect(JSON.stringify(allAdminTree)).toContain('menu-inactive-parent');
    expect(JSON.stringify(allAdminTree)).toContain('menu-inactive-child');
  });

  it('rejects deactivating a menu that still has active child menus', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const parentId = await insertMenu({ code: `deact-parent-${suffix}` });
    await insertMenu({
      code: `deact-child-${suffix}`,
      parentId,
      url: `/deact-child-${suffix}`,
    });

    await expect(
      menusService.update(
        parentId,
        { is_active: false },
        {
          id: 1,
          sessionId: '00000000-0000-4000-8000-000000000000',
          username: 'tester',
          name: 'Tester',
        },
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
  });

  it('deletes a menu subtree in one transaction', async () => {
    const parentId = await insertMenu({ code: 'delete-parent' });
    await insertMenu({
      code: 'delete-child',
      parentId,
      url: '/delete-child',
    });

    await menusService.remove(parentId, {
      id: 1,
      sessionId: '00000000-0000-4000-8000-000000000000',
      username: 'tester',
      name: 'Tester',
    });

    const result = await db.execute<{ count: number }>(sql`
      select count(*)::int as count
      from m_menus
      where code in ('delete-parent', 'delete-child')
    `);
    expect(Number(result.rows[0]!.count)).toBe(0);
  });

  it('enforces case-insensitive uniqueness on m_products.code', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const upperCode = `SKU-CASE-${suffix}`;
    const lowerCode = `sku-case-${suffix}`;

    await db.execute(sql`
      insert into m_products (code, name, brand, category, unit, price, stock)
      values (${upperCode}, 'Case Product', 'Brand', 'Category', 'pcs', 100, 1)
    `);

    let duplicateCode: string | undefined;
    try {
      await db.execute(sql`
        insert into m_products (code, name, brand, category, unit, price, stock)
        values (${lowerCode}, 'Duplicate Case Product', 'Brand', 'Category', 'pcs', 100, 1)
      `);
    } catch (error) {
      duplicateCode = pgErrorCode(error);
    }
    expect(duplicateCode).toBe('23505');
  });

  it('preserves lockout when concurrent wrong-password logins race past attempt 5 (H-01)', async () => {
    const username = `lockrace-${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const userId = await insertUser(username);
    await db.execute(sql`
      update m_users
      set failed_login_attempts = 4, locked_until = null
      where m_users_id = ${userId}
    `);

    let waiting = 0;
    let releaseBarrier!: () => void;
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });
    const passwords = {
      verify: vi.fn(async () => {
        waiting += 1;
        if (waiting === 2) releaseBarrier();
        await barrier;
        return false;
      }),
      verifyDummy: vi.fn().mockResolvedValue(undefined),
    } as unknown as PasswordService;
    const authService = new AuthService(
      fakeDatabase,
      passwords,
      new TokenService(new JwtService()),
      sessions,
      { getOrCreate: vi.fn(), rotate: vi.fn() } as unknown as CsrfService,
      { record: vi.fn() } as unknown as AuditService,
      new PermissionService(fakeDatabase),
      menuService,
    );
    const req = {
      ip: '127.0.0.1',
      cookies: {},
      get: vi.fn(),
    } as unknown as Request;
    const res = {
      cookie: vi.fn(),
      clearCookie: vi.fn(),
    } as unknown as Response;

    const results = await Promise.allSettled([
      authService.login(
        { username, password: 'wrong', remember: false },
        req,
        res,
      ),
      authService.login(
        { username, password: 'wrong', remember: false },
        req,
        res,
      ),
    ]);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);

    const check = await db.execute<{
      failed_login_attempts: number;
      is_locked: boolean;
    }>(sql`
      select failed_login_attempts, (locked_until is not null and locked_until > now()) as is_locked
      from m_users
      where m_users_id = ${userId}
    `);
    expect(check.rows[0]?.is_locked).toBe(true);
    expect(Number(check.rows[0]?.failed_login_attempts)).toBe(0);
  });

  it('prevents concurrent menu moves from creating a 2-node cycle and supports CYCLE query (H-02)', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const actorId = await insertUser(`cycle-actor-${suffix}`);
    const menuA = await insertMenu({ code: `cycle-a-${suffix}` });
    const menuB = await insertMenu({ code: `cycle-b-${suffix}` });
    const actor = {
      id: actorId,
      sessionId: '00000000-0000-4000-8000-000000000000',
      username: `cycle-actor-${suffix}`,
      name: 'Tester',
    };

    const results = await Promise.allSettled([
      menusService.update(menuA, { parent_id: menuB }, actor),
      menusService.update(menuB, { parent_id: menuA }, actor),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
    });

    const rows = await db.execute<{ id: number; parent_id: number | null }>(sql`
      select m_menus_id as id, parent_id
      from m_menus
      where m_menus_id in (${menuA}, ${menuB})
    `);
    const parentById = new Map(
      rows.rows.map((r) => [
        Number(r.id),
        r.parent_id === null ? null : Number(r.parent_id),
      ]),
    );
    expect(
      parentById.get(menuA) === menuB && parentById.get(menuB) === menuA,
    ).toBe(false);

    // Verify loadActiveMenus() with PostgreSQL CYCLE clause handles corrupted cycle safely.
    await db.execute(
      sql`update m_menus set parent_id = ${menuB} where m_menus_id = ${menuA}`,
    );
    await db.execute(
      sql`update m_menus set parent_id = ${menuA} where m_menus_id = ${menuB}`,
    );
    const activeTree = await menuService.treeForAdmin(false);
    expect(Array.isArray(activeTree)).toBe(true);
    const allTree = await menuService.treeForAdmin(true);
    expect(Array.isArray(allTree)).toBe(true);
    await db.execute(
      sql`delete from m_menus where m_menus_id in (${menuA}, ${menuB})`,
    );
  });

  it('prevents concurrent deactivation of the last two active super-admins without deadlock (M-01)', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const superRoleId = await insertRole(`sa-race-${suffix}`, true);
    const sa1 = await insertUser(`sa1-${suffix}`);
    const sa2 = await insertUser(`sa2-${suffix}`);
    await db.execute(sql`
      insert into r_user_roles (user_id, role_id)
      values (${sa1}, ${superRoleId}), (${sa2}, ${superRoleId})
    `);

    const usersService = new UsersService(
      fakeDatabase,
      { record: vi.fn() } as unknown as AuditService,
      new PermissionService(fakeDatabase),
      { hash: vi.fn() } as unknown as PasswordService,
      sessions,
    );
    const actor1 = {
      id: sa1,
      sessionId: '00000000-0000-4000-8000-000000000001',
      username: `sa1-${suffix}`,
      name: 'SA1',
    };
    const actor2 = {
      id: sa2,
      sessionId: '00000000-0000-4000-8000-000000000002',
      username: `sa2-${suffix}`,
      name: 'SA2',
    };

    try {
      const results = await Promise.allSettled([
        usersService.update(sa2, { is_active: false }, actor1),
        usersService.update(sa1, { is_active: false }, actor2),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toMatchObject({
        status: 409,
        code: 'CONFLICT',
      });

      const activeCount = await db.execute<{ count: number }>(sql`
        select count(distinct u.m_users_id)::int as count
        from m_users u
        join r_user_roles ur on ur.user_id = u.m_users_id
        join m_roles r on r.m_roles_id = ur.role_id
        where u.is_active = true
          and r.is_super_admin = true
          and r.is_active = true
      `);
      expect(Number(activeCount.rows[0]!.count)).toBe(1);
    } finally {
      await db.execute(
        sql`delete from m_users where m_users_id in (${sa1}, ${sa2})`,
      );
      await db.execute(
        sql`delete from m_roles where m_roles_id = ${superRoleId}`,
      );
    }
  });

  it('returns 404 and audits once on concurrent product deletes (M-03)', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const inserted = await db.execute<IdRow>(sql`
      insert into m_products (code, name, brand, category, unit, price, stock)
      values (${`DEL-${suffix}`}, 'Delete Race', 'Brand', 'Category', 'pcs', 10, 1)
      returning m_products_id as id
    `);
    const productId = Number(inserted.rows[0]!.id);
    const auditRecord = vi.fn().mockResolvedValue(undefined);
    const productsService = new ProductsService(fakeDatabase, {
      record: auditRecord,
    } as unknown as AuditService);
    const actor = {
      id: 1,
      sessionId: '00000000-0000-4000-8000-000000000000',
      username: 'tester',
      name: 'Tester',
    };

    const results = await Promise.allSettled([
      productsService.remove(productId, actor),
      productsService.remove(productId, actor),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(auditRecord).toHaveBeenCalledTimes(1);
  });
});
