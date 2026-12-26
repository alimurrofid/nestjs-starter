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
import {
  pgErrorCode,
  pgErrorConstraint,
} from '../../src/common/errors/pg-error.js';
import type { DatabaseService } from '../../src/database/database.service.js';
import * as schema from '../../src/database/schema/index.js';
import { AccessService } from '../../src/modules/access/access.service.js';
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

  it('enforces case-insensitive, partial, and expression unique indexes', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const userIds: number[] = [];
    const extraRoleIds: number[] = [];
    const extraPermissionIds: number[] = [];
    const extraMenuIds: number[] = [];
    try {
      // Case-insensitive email uniqueness and multiple NULL emails allowed.
      const first = await db.execute<IdRow>(sql`
        insert into m_users (name, username, email, password_hash)
        values ('Email One', ${`email-one-${suffix}`}, ${`CaseEmail-${suffix}@Example.com`}, 'x')
        returning m_users_id as id
      `);
      const firstId = Number(first.rows[0]!.id);
      userIds.push(firstId);

      let duplicateEmail: string | undefined;
      try {
        await db.execute(sql`
          insert into m_users (name, username, email, password_hash)
          values ('Email Two', ${`email-two-${suffix}`}, ${`caseemail-${suffix}@example.com`}, 'x')
        `);
      } catch (error) {
        duplicateEmail = pgErrorCode(error);
      }
      expect(duplicateEmail).toBe('23505');

      for (const username of [
        `null-email-a-${suffix}`,
        `null-email-b-${suffix}`,
      ]) {
        const nullEmail = await db.execute<IdRow>(sql`
          insert into m_users (name, username, email, password_hash)
          values ('No Email', ${username}, null, 'x')
          returning m_users_id as id
        `);
        userIds.push(Number(nullEmail.rows[0]!.id));
      }

      // Single super-admin partial unique index.
      const existingSuper = await db.execute<IdRow>(sql`
        select m_roles_id as id from m_roles where is_super_admin = true limit 1
      `);
      if (existingSuper.rows.length === 0) {
        const superRole = await db.execute<IdRow>(sql`
          insert into m_roles (code, name, is_super_admin)
          values (${`sa-unique-${suffix}`}, 'Super Unique', true)
          returning m_roles_id as id
        `);
        extraRoleIds.push(Number(superRole.rows[0]!.id));
      }
      let secondSuperCode: string | undefined;
      try {
        await db.execute(sql`
          insert into m_roles (code, name, is_super_admin)
          values (${`sa-second-${suffix}`}, 'Second Super', true)
        `);
      } catch (error) {
        secondSuperCode = pgErrorCode(error);
      }
      expect(secondSuperCode).toBe('23505');

      // Role, permission, and menu code unique indexes.
      const role = await db.execute<IdRow>(sql`
        insert into m_roles (code, name) values (${`role-uniq-${suffix}`}, 'Role')
        returning m_roles_id as id
      `);
      const roleId = Number(role.rows[0]!.id);
      extraRoleIds.push(roleId);
      let duplicateRole: string | undefined;
      try {
        await db.execute(sql`
          insert into m_roles (code, name) values (${`role-uniq-${suffix}`}, 'Duplicate')
        `);
      } catch (error) {
        duplicateRole = pgErrorCode(error);
      }
      expect(duplicateRole).toBe('23505');

      const permission = await db.execute<IdRow>(sql`
        insert into m_permissions (code, name, group_name)
        values (${`perm-uniq-${suffix}`}, 'Permission', 'test')
        returning m_permissions_id as id
      `);
      const permissionId = Number(permission.rows[0]!.id);
      extraPermissionIds.push(permissionId);
      let duplicatePermission: string | undefined;
      try {
        await db.execute(sql`
          insert into m_permissions (code, name, group_name)
          values (${`perm-uniq-${suffix}`}, 'Duplicate', 'test')
        `);
      } catch (error) {
        duplicatePermission = pgErrorCode(error);
      }
      expect(duplicatePermission).toBe('23505');

      const menu = await db.execute<IdRow>(sql`
        insert into m_menus (code, name, permission_id)
        values (${`menu-uniq-${suffix}`}, 'Menu', ${permissionId})
        returning m_menus_id as id
      `);
      const menuId = Number(menu.rows[0]!.id);
      extraMenuIds.push(menuId);
      let duplicateMenu: string | undefined;
      try {
        await db.execute(sql`
          insert into m_menus (code, name, permission_id)
          values (${`menu-uniq-${suffix}`}, 'Duplicate', ${permissionId})
        `);
      } catch (error) {
        duplicateMenu = pgErrorCode(error);
      }
      expect(duplicateMenu).toBe('23505');

      // Pivot composite unique indexes for role_permissions/user_permissions.
      await db.execute(sql`
        insert into r_role_permissions (role_id, permission_id)
        values (${roleId}, ${permissionId})
      `);
      let duplicateRolePermission: string | undefined;
      try {
        await db.execute(sql`
          insert into r_role_permissions (role_id, permission_id)
          values (${roleId}, ${permissionId})
        `);
      } catch (error) {
        duplicateRolePermission = pgErrorCode(error);
      }
      expect(duplicateRolePermission).toBe('23505');

      const pivotUser = userIds[0]!;
      await db.execute(sql`
        insert into r_user_permissions (user_id, permission_id)
        values (${pivotUser}, ${permissionId})
      `);
      let duplicateUserPermission: string | undefined;
      try {
        await db.execute(sql`
          insert into r_user_permissions (user_id, permission_id)
          values (${pivotUser}, ${permissionId})
        `);
      } catch (error) {
        duplicateUserPermission = pgErrorCode(error);
      }
      expect(duplicateUserPermission).toBe('23505');

      // Session refresh hash unique index.
      const sessionHash = `hash-${suffix}`;
      await db.execute(sql`
        insert into m_user_sessions (user_id, refresh_token_hash, expires_at)
        values (${pivotUser}, ${sessionHash}, now() + interval '1 day')
      `);
      let duplicateSessionHash: string | undefined;
      try {
        await db.execute(sql`
          insert into m_user_sessions (user_id, refresh_token_hash, expires_at)
          values (${pivotUser}, ${sessionHash}, now() + interval '1 day')
        `);
      } catch (error) {
        duplicateSessionHash = pgErrorCode(error);
      }
      expect(duplicateSessionHash).toBe('23505');
    } finally {
      for (const menuId of extraMenuIds) {
        await db.execute(sql`delete from m_menus where m_menus_id = ${menuId}`);
      }
      for (const userId of userIds) {
        await db.execute(sql`delete from m_users where m_users_id = ${userId}`);
      }
      for (const roleId of extraRoleIds) {
        await db.execute(sql`delete from m_roles where m_roles_id = ${roleId}`);
      }
      for (const permissionId of extraPermissionIds) {
        await db.execute(sql`
          delete from m_permissions where m_permissions_id = ${permissionId}
        `);
      }
    }
  });

  it('enforces product price/stock and menu URL/self-parent check constraints', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const permissionId = await insertPermission(`check.perm.${suffix}`);
    const menuIds: number[] = [];
    let productId: number | undefined;
    try {
      const priceError = await db
        .execute(
          sql`
          insert into m_products (code, name, brand, category, unit, price, stock)
          values (${`neg-price-${suffix}`}, 'Negative Price', 'B', 'C', 'pcs', -1, 1)
        `,
        )
        .catch((error: unknown) => error);
      expect(pgErrorCode(priceError)).toBe('23514');
      expect(pgErrorConstraint(priceError)).toBe('ck_products_price');

      const stockError = await db
        .execute(
          sql`
          insert into m_products (code, name, brand, category, unit, price, stock)
          values (${`neg-stock-${suffix}`}, 'Negative Stock', 'B', 'C', 'pcs', 0, -1)
        `,
        )
        .catch((error: unknown) => error);
      expect(pgErrorCode(stockError)).toBe('23514');
      expect(pgErrorConstraint(stockError)).toBe('ck_products_stock');

      const product = await db.execute<IdRow>(sql`
        insert into m_products (code, name, brand, category, unit, price, stock)
        values (${`check-product-${suffix}`}, 'Valid', 'B', 'C', 'pcs', 10, 1)
        returning m_products_id as id
      `);
      productId = Number(product.rows[0]!.id);
      const updateStockError = await db
        .execute(
          sql`
          update m_products set stock = -1 where m_products_id = ${productId}
        `,
        )
        .catch((error: unknown) => error);
      expect(pgErrorCode(updateStockError)).toBe('23514');

      const invalidUrl = await db
        .execute(
          sql`
          insert into m_menus (code, name, url, permission_id)
          values (${`bad-url-${suffix}`}, 'Bad URL', 'dashboard', ${permissionId})
        `,
        )
        .catch((error: unknown) => error);
      expect(pgErrorCode(invalidUrl)).toBe('23514');
      expect(pgErrorConstraint(invalidUrl)).toBe('ck_menus_url');

      const menu = await db.execute<IdRow>(sql`
        insert into m_menus (code, name, url, permission_id)
        values (${`check-menu-${suffix}`}, 'Valid Menu', '/ok', ${permissionId})
        returning m_menus_id as id
      `);
      const menuId = Number(menu.rows[0]!.id);
      menuIds.push(menuId);
      const selfParent = await db
        .execute(
          sql`
          update m_menus set parent_id = ${menuId} where m_menus_id = ${menuId}
        `,
        )
        .catch((error: unknown) => error);
      expect(pgErrorCode(selfParent)).toBe('23514');
      expect(pgErrorConstraint(selfParent)).toBe('ck_menus_not_self_parent');
    } finally {
      if (productId !== undefined) {
        await db.execute(
          sql`delete from m_products where m_products_id = ${productId}`,
        );
      }
      for (const menuId of menuIds) {
        await db.execute(sql`delete from m_menus where m_menus_id = ${menuId}`);
      }
      await db.execute(
        sql`delete from m_permissions where m_permissions_id = ${permissionId}`,
      );
    }
  });

  it('enforces foreign-key cascade, set-null audit columns, and menu restrict rules', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const actorId = await insertUser(`fk-actor-${suffix}`);
    const targetId = await insertUser(`fk-target-${suffix}`);
    const roleId = await insertRole(`fk-role-${suffix}`);
    const permissionId = await insertPermission(`fk.perm.${suffix}`);
    const menuIds: number[] = [];
    let productId: number | undefined;
    try {
      const menu = await db.execute<IdRow>(sql`
        insert into m_menus (code, name, permission_id, created_by, updated_by)
        values (${`fk-menu-${suffix}`}, 'FK Menu', ${permissionId}, ${actorId}, ${actorId})
        returning m_menus_id as id
      `);
      const menuId = Number(menu.rows[0]!.id);
      menuIds.push(menuId);

      const product = await db.execute<IdRow>(sql`
        insert into m_products (code, name, brand, category, unit, price, stock, created_by, updated_by)
        values (${`FK-${suffix}`}, 'FK Product', 'B', 'C', 'pcs', 10, 1, ${actorId}, ${actorId})
        returning m_products_id as id
      `);
      productId = Number(product.rows[0]!.id);

      const roleCreated = await db.execute<IdRow>(sql`
        update m_roles
        set created_by = ${actorId}, updated_by = ${actorId}
        where m_roles_id = ${roleId}
        returning m_roles_id as id
      `);
      expect(roleCreated.rows[0]?.id).toBeDefined();

      await db.execute(sql`
        insert into r_user_roles (user_id, role_id) values (${targetId}, ${roleId})
      `);
      await db.execute(sql`
        insert into r_role_permissions (role_id, permission_id)
        values (${roleId}, ${permissionId})
      `);
      await db.execute(sql`
        insert into r_user_permissions (user_id, permission_id)
        values (${targetId}, ${permissionId})
      `);
      await sessions.createSession(targetId, false);

      // Deleting the target user cascades pivots and sessions.
      await db.execute(sql`delete from m_users where m_users_id = ${targetId}`);
      const cascaded = await db.execute<{ count: number }>(sql`
        select
          (select count(*)::int from r_user_roles where user_id = ${targetId}) as user_roles,
          (select count(*)::int from r_user_permissions where user_id = ${targetId}) as user_permissions,
          (select count(*)::int from m_user_sessions where user_id = ${targetId}) as sessions
      `);
      expect(cascaded.rows[0]).toMatchObject({
        user_roles: 0,
        user_permissions: 0,
        sessions: 0,
      });
      const rolePerm = await db.execute<{ count: number }>(sql`
        select count(*)::int as count
        from r_role_permissions
        where role_id = ${roleId} and permission_id = ${permissionId}
      `);
      expect(Number(rolePerm.rows[0]!.count)).toBe(1);

      // Deleting the actor nulls audit columns on remaining entities.
      await db.execute(sql`delete from m_users where m_users_id = ${actorId}`);
      const auditNulls = await db.execute<{
        menu_created_by: number | null;
        menu_updated_by: number | null;
        product_created_by: number | null;
        product_updated_by: number | null;
        role_created_by: number | null;
        role_updated_by: number | null;
      }>(sql`
        select
          (select created_by from m_menus where m_menus_id = ${menuId}) as menu_created_by,
          (select updated_by from m_menus where m_menus_id = ${menuId}) as menu_updated_by,
          (select created_by from m_products where m_products_id = ${productId}) as product_created_by,
          (select updated_by from m_products where m_products_id = ${productId}) as product_updated_by,
          (select created_by from m_roles where m_roles_id = ${roleId}) as role_created_by,
          (select updated_by from m_roles where m_roles_id = ${roleId}) as role_updated_by
      `);
      expect(auditNulls.rows[0]).toEqual({
        menu_created_by: null,
        menu_updated_by: null,
        product_created_by: null,
        product_updated_by: null,
        role_created_by: null,
        role_updated_by: null,
      });

      // Menu permission/parent foreign keys restrict deletion.
      const child = await db.execute<IdRow>(sql`
        insert into m_menus (code, name, parent_id, permission_id)
        values (${`fk-child-${suffix}`}, 'FK Child', ${menuId}, ${permissionId})
        returning m_menus_id as id
      `);
      const childId = Number(child.rows[0]!.id);
      menuIds.push(childId);

      const permissionDelete = await db
        .execute(
          sql`
          delete from m_permissions where m_permissions_id = ${permissionId}
        `,
        )
        .catch((error: unknown) => error);
      expect(pgErrorCode(permissionDelete)).toBe('23001');

      const parentDelete = await db
        .execute(sql`delete from m_menus where m_menus_id = ${menuId}`)
        .catch((error: unknown) => error);
      expect(pgErrorCode(parentDelete)).toBe('23001');

      await db.execute(sql`delete from m_menus where m_menus_id = ${childId}`);
      await db.execute(sql`delete from m_menus where m_menus_id = ${menuId}`);
      menuIds.length = 0;
      await db.execute(
        sql`delete from m_permissions where m_permissions_id = ${permissionId}`,
      );
    } finally {
      for (const menuId of [...menuIds].reverse()) {
        await db.execute(sql`delete from m_menus where m_menus_id = ${menuId}`);
      }
      if (productId !== undefined) {
        await db.execute(
          sql`delete from m_products where m_products_id = ${productId}`,
        );
      }
      await db.execute(sql`delete from m_roles where m_roles_id = ${roleId}`);
      await db.execute(sql`
        delete from m_permissions where m_permissions_id = ${permissionId}
      `);
      await db.execute(
        sql`delete from m_users where m_users_id in (${actorId}, ${targetId})`,
      );
    }
  });

  it('maintains updated_at through database triggers on all entity and pivot tables', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const userId = await insertUser(`trg-user-${suffix}`);
    const roleId = await insertRole(`trg-role-${suffix}`);
    const permissionId = await insertPermission(`trg.perm.${suffix}`);
    const menuId = await insertMenu({
      code: `trg-menu-${suffix}`,
      permissionId,
      url: `/trg-${suffix}`,
    });
    const product = await db.execute<IdRow>(sql`
      insert into m_products (code, name, brand, category, unit, price, stock)
      values (${`TRG-${suffix}`}, 'Trigger Product', 'B', 'C', 'pcs', 10, 1)
      returning m_products_id as id
    `);
    const productId = Number(product.rows[0]!.id);
    try {
      await db.execute(sql`
        insert into r_user_roles (user_id, role_id) values (${userId}, ${roleId})
      `);
      await db.execute(sql`
        insert into r_role_permissions (role_id, permission_id)
        values (${roleId}, ${permissionId})
      `);
      await db.execute(sql`
        insert into r_user_permissions (user_id, permission_id)
        values (${userId}, ${permissionId})
      `);

      const updates: [string, string, number][] = [
        ['m_users', 'm_users_id', userId],
        ['m_roles', 'm_roles_id', roleId],
        ['m_permissions', 'm_permissions_id', permissionId],
        ['m_menus', 'm_menus_id', menuId],
        ['m_products', 'm_products_id', productId],
      ];
      for (const [table, idColumn, id] of updates) {
        const result = await db.execute<{
          updated_at: Date | string | null;
        }>(sql`
          update ${sql.identifier(table)} set updated_at = updated_at
          where ${sql.identifier(idColumn)} = ${id}
          returning updated_at
        `);
        expect(result.rows[0]?.updated_at, `${table} trigger`).not.toBeNull();
      }
      const pivots: [string, string, string, number, number][] = [
        ['r_user_roles', 'r_user_roles_id', 'updated_by', userId, roleId],
        [
          'r_role_permissions',
          'r_role_permissions_id',
          'role_id',
          roleId,
          permissionId,
        ],
        [
          'r_user_permissions',
          'r_user_permissions_id',
          'user_id',
          userId,
          permissionId,
        ],
      ];
      for (const [table, idColumn, column, firstId, secondId] of pivots) {
        const columnName =
          table === 'r_user_roles'
            ? 'r_user_roles_id'
            : table === 'r_role_permissions'
              ? 'r_role_permissions_id'
              : 'r_user_permissions_id';
        const filter =
          table === 'r_user_roles'
            ? sql`user_id = ${firstId} and role_id = ${secondId}`
            : table === 'r_role_permissions'
              ? sql`role_id = ${firstId} and permission_id = ${secondId}`
              : sql`user_id = ${firstId} and permission_id = ${secondId}`;
        const result = await db.execute<{
          updated_at: Date | string | null;
        }>(sql`
          update ${sql.identifier(table)} set ${sql.identifier(column)} = ${sql.identifier(column)}
          where ${filter}
          returning updated_at
        `);
        expect(result.rows[0]?.updated_at, `${table} trigger`).not.toBeNull();
        expect(idColumn).toBeTruthy();
        expect(columnName).toBeTruthy();
      }
    } finally {
      await db.execute(sql`delete from m_menus where m_menus_id = ${menuId}`);
      await db.execute(sql`delete from m_users where m_users_id = ${userId}`);
      await db.execute(sql`delete from m_roles where m_roles_id = ${roleId}`);
      await db.execute(
        sql`delete from m_products where m_products_id = ${productId}`,
      );
      await db.execute(
        sql`delete from m_permissions where m_permissions_id = ${permissionId}`,
      );
    }
  });

  it('evaluates v_user_permissions semantics for active roles, direct grants, and inactive entities', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const activeUserId = await insertUser(`view-active-${suffix}`);
    const inactiveUserId = await insertUser(`view-inactive-${suffix}`);
    const activeRoleId = await insertRole(`view-active-role-${suffix}`);
    const inactiveRoleId = await insertRole(`view-inactive-role-${suffix}`);
    const directPermissionId = await insertPermission(`view.direct.${suffix}`);
    const bothPermissionId = await insertPermission(`view.both.${suffix}`);
    const rolePermissionId = await insertPermission(`view.role.${suffix}`);
    const inactiveRolePermissionId = await insertPermission(
      `view.inactive.role.${suffix}`,
    );
    const inactivePermissionId = await insertPermission(
      `view.inactive.perm.${suffix}`,
    );
    try {
      await db.execute(sql`
        update m_users set is_active = false where m_users_id = ${inactiveUserId}
      `);
      await db.execute(sql`
        update m_roles set is_active = false where m_roles_id = ${inactiveRoleId}
      `);
      await db.execute(sql`
        update m_permissions set is_active = false where m_permissions_id = ${inactivePermissionId}
      `);

      await db.execute(sql`
        insert into r_user_roles (user_id, role_id)
        values (${activeUserId}, ${activeRoleId}),
               (${activeUserId}, ${inactiveRoleId}),
               (${inactiveUserId}, ${activeRoleId})
      `);
      await db.execute(sql`
        insert into r_role_permissions (role_id, permission_id)
        values (${activeRoleId}, ${rolePermissionId}),
               (${activeRoleId}, ${bothPermissionId}),
               (${activeRoleId}, ${inactivePermissionId}),
               (${inactiveRoleId}, ${inactiveRolePermissionId})
      `);
      await db.execute(sql`
        insert into r_user_permissions (user_id, permission_id)
        values (${activeUserId}, ${directPermissionId}),
               (${activeUserId}, ${bothPermissionId}),
               (${inactiveUserId}, ${directPermissionId})
      `);

      const rows = await db.execute<{
        permission_code: string;
        permission_source: string;
      }>(sql`
        select permission_code, permission_source
        from v_user_permissions
        where user_id = ${activeUserId}
        order by permission_code
      `);
      expect(rows.rows).toEqual([
        {
          permission_code: `view.both.${suffix}`,
          permission_source: 'USER_LEVEL',
        },
        {
          permission_code: `view.direct.${suffix}`,
          permission_source: 'USER_LEVEL',
        },
        {
          permission_code: `view.role.${suffix}`,
          permission_source: 'ROLE_LEVEL',
        },
      ]);

      const counts = await db.execute<{ count: number }>(sql`
        select count(*)::int as count
        from v_user_permissions
        where user_id = ${activeUserId} and permission_code = ${`view.both.${suffix}`}
      `);
      expect(Number(counts.rows[0]!.count)).toBe(1);

      const inactiveRows = await db.execute(sql`
        select permission_code from v_user_permissions where user_id = ${inactiveUserId}
      `);
      expect(inactiveRows.rows).toHaveLength(0);
    } finally {
      await db.execute(
        sql`delete from m_users where m_users_id in (${activeUserId}, ${inactiveUserId})`,
      );
      await db.execute(
        sql`delete from m_roles where m_roles_id in (${activeRoleId}, ${inactiveRoleId})`,
      );
      const permissionIds = [
        directPermissionId,
        bothPermissionId,
        rolePermissionId,
        inactiveRolePermissionId,
        inactivePermissionId,
      ];
      for (const id of permissionIds) {
        await db.execute(
          sql`delete from m_permissions where m_permissions_id = ${id}`,
        );
      }
    }
  });

  it('evaluates v_user_menu_access semantics for direct, role, denied, and inactive entities', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const activeUserId = await insertUser(`menuview-active-${suffix}`);
    const inactiveUserId = await insertUser(`menuview-inactive-${suffix}`);
    const roleId = await insertRole(`menuview-role-${suffix}`);
    const directPerm = await insertPermission(`menuview.direct.${suffix}`);
    const rolePerm = await insertPermission(`menuview.role.${suffix}`);
    const bothPerm = await insertPermission(`menuview.both.${suffix}`);
    const deniedPerm = await insertPermission(`menuview.denied.${suffix}`);
    const inactivePerm = await insertPermission(`menuview.inactive.${suffix}`);
    const menuIds: number[] = [];
    try {
      await db.execute(sql`
        update m_users set is_active = false where m_users_id = ${inactiveUserId}
      `);
      await db.execute(sql`
        update m_permissions set is_active = false where m_permissions_id = ${inactivePerm}
      `);
      await db.execute(sql`
        insert into r_user_roles (user_id, role_id)
        values (${activeUserId}, ${roleId}), (${inactiveUserId}, ${roleId})
      `);
      await db.execute(sql`
        insert into r_role_permissions (role_id, permission_id)
        values (${roleId}, ${rolePerm}), (${roleId}, ${bothPerm})
      `);
      await db.execute(sql`
        insert into r_user_permissions (user_id, permission_id)
        values (${activeUserId}, ${directPerm}), (${activeUserId}, ${bothPerm})
      `);

      const menuDefs: {
        code: string;
        permissionId: number;
        isActive?: boolean;
      }[] = [
        { code: `mv-direct-${suffix}`, permissionId: directPerm },
        { code: `mv-role-${suffix}`, permissionId: rolePerm },
        { code: `mv-both-${suffix}`, permissionId: bothPerm },
        { code: `mv-denied-${suffix}`, permissionId: deniedPerm },
        { code: `mv-inactive-perm-${suffix}`, permissionId: inactivePerm },
        {
          code: `mv-inactive-menu-${suffix}`,
          permissionId: rolePerm,
          isActive: false,
        },
      ];
      const menuIdByCode = new Map<string, number>();
      for (const def of menuDefs) {
        const inserted = await db.execute<IdRow>(sql`
          insert into m_menus (code, name, permission_id, is_active)
          values (${def.code}, ${def.code}, ${def.permissionId}, ${def.isActive ?? true})
          returning m_menus_id as id
        `);
        const id = Number(inserted.rows[0]!.id);
        menuIds.push(id);
        menuIdByCode.set(def.code, id);
      }

      const rows = await db.execute<{
        menu_code: string;
        is_allowed: boolean;
        permission_source: string | null;
      }>(sql`
        select menu_code, is_allowed, permission_source
        from v_user_menu_access
        where user_id = ${activeUserId}
      `);
      const byCode = new Map(rows.rows.map((row) => [row.menu_code, row]));
      expect(byCode.get(`mv-direct-${suffix}`)).toMatchObject({
        is_allowed: true,
        permission_source: 'USER_LEVEL',
      });
      expect(byCode.get(`mv-role-${suffix}`)).toMatchObject({
        is_allowed: true,
        permission_source: 'ROLE_LEVEL',
      });
      expect(byCode.get(`mv-both-${suffix}`)).toMatchObject({
        is_allowed: true,
        permission_source: 'USER_LEVEL',
      });
      expect(byCode.get(`mv-denied-${suffix}`)).toMatchObject({
        is_allowed: false,
        permission_source: null,
      });
      expect(byCode.get(`mv-inactive-perm-${suffix}`)).toMatchObject({
        is_allowed: false,
        permission_source: null,
      });
      expect(byCode.has(`mv-inactive-menu-${suffix}`)).toBe(false);

      const inactiveRows = await db.execute(sql`
        select menu_code from v_user_menu_access where user_id = ${inactiveUserId}
      `);
      expect(inactiveRows.rows).toHaveLength(0);
    } finally {
      for (const menuId of menuIds) {
        await db.execute(sql`delete from m_menus where m_menus_id = ${menuId}`);
      }
      await db.execute(
        sql`delete from m_users where m_users_id in (${activeUserId}, ${inactiveUserId})`,
      );
      await db.execute(sql`delete from m_roles where m_roles_id = ${roleId}`);
      for (const permissionId of [
        directPerm,
        rolePerm,
        bothPerm,
        deniedPerm,
        inactivePerm,
      ]) {
        await db.execute(sql`
          delete from m_permissions where m_permissions_id = ${permissionId}
        `);
      }
    }
  });

  it('preserves created_at and created_by for unchanged pivot rows during reconciliation', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const actorOneId = await insertUser(`reconcile-a1-${suffix}`);
    const actorTwoId = await insertUser(`reconcile-a2-${suffix}`);
    const targetUserId = await insertUser(`reconcile-target-${suffix}`);
    const roleOneId = await insertRole(`reconcile-role1-${suffix}`);
    const roleTwoId = await insertRole(`reconcile-role2-${suffix}`);
    const permOneId = await insertPermission(`reconcile.perm1.${suffix}`);
    const permTwoId = await insertPermission(`reconcile.perm2.${suffix}`);
    const actorOne = {
      id: actorOneId,
      sessionId: '00000000-0000-4000-8000-000000000001',
      username: `a1-${suffix}`,
      name: 'Actor One',
    };
    const actorTwo = {
      id: actorTwoId,
      sessionId: '00000000-0000-4000-8000-000000000002',
      username: `a2-${suffix}`,
      name: 'Actor Two',
    };
    const permissionService = {
      isSuperAdminUser: vi.fn().mockResolvedValue(false),
      getEffectivePermissions: vi.fn().mockResolvedValue([]),
      invalidate: vi.fn(),
      invalidateUsersWithRole: vi.fn(),
    };
    try {
      const accessService = new AccessService(
        fakeDatabase,
        { record: vi.fn() } as unknown as AuditService,
        permissionService as unknown as PermissionService,
      );

      await accessService.setRolePermissions(
        roleOneId,
        { permissions: [permOneId] },
        actorOne,
      );
      const roleBefore = await db.execute<{
        created_at: Date | string;
        created_by: number;
      }>(sql`
        select created_at, created_by
        from r_role_permissions
        where role_id = ${roleOneId} and permission_id = ${permOneId}
      `);
      const originalRolePerm = roleBefore.rows[0]!;

      await accessService.setRolePermissions(
        roleOneId,
        { permissions: [permOneId, permTwoId] },
        actorTwo,
      );
      const roleAfter = await db.execute<{
        permission_id: number;
        created_at: Date | string;
        created_by: number | string;
      }>(sql`
        select permission_id, created_at, created_by
        from r_role_permissions
        where role_id = ${roleOneId}
        order by permission_id
      `);
      const unchangedRolePerm = roleAfter.rows.find(
        (row) => Number(row.permission_id) === permOneId,
      )!;
      const addedRolePerm = roleAfter.rows.find(
        (row) => Number(row.permission_id) === permTwoId,
      )!;
      expect(Number(unchangedRolePerm.created_by)).toBe(actorOneId);
      expect(String(unchangedRolePerm.created_at)).toBe(
        String(originalRolePerm.created_at),
      );
      expect(Number(addedRolePerm.created_by)).toBe(actorTwoId);

      await accessService.setUserAccess(
        targetUserId,
        { roles: [roleOneId], direct_permissions: [permOneId] },
        actorOne,
      );
      const userRoleBefore = await db.execute<{
        created_at: Date | string;
        created_by: number;
      }>(sql`
        select created_at, created_by
        from r_user_roles
        where user_id = ${targetUserId} and role_id = ${roleOneId}
      `);
      const userPermBefore = await db.execute<{
        created_at: Date | string;
        created_by: number;
      }>(sql`
        select created_at, created_by
        from r_user_permissions
        where user_id = ${targetUserId} and permission_id = ${permOneId}
      `);

      await accessService.setUserAccess(
        targetUserId,
        {
          roles: [roleOneId, roleTwoId],
          direct_permissions: [permOneId, permTwoId],
        },
        actorTwo,
      );
      const userRolesAfter = await db.execute<{
        role_id: number;
        created_at: Date | string;
        created_by: number | string;
      }>(sql`
        select role_id, created_at, created_by
        from r_user_roles
        where user_id = ${targetUserId}
        order by role_id
      `);
      const userPermsAfter = await db.execute<{
        permission_id: number;
        created_at: Date | string;
        created_by: number | string;
      }>(sql`
        select permission_id, created_at, created_by
        from r_user_permissions
        where user_id = ${targetUserId}
        order by permission_id
      `);
      const unchangedUserRole = userRolesAfter.rows.find(
        (row) => Number(row.role_id) === roleOneId,
      )!;
      const addedUserRole = userRolesAfter.rows.find(
        (row) => Number(row.role_id) === roleTwoId,
      )!;
      const unchangedUserPerm = userPermsAfter.rows.find(
        (row) => Number(row.permission_id) === permOneId,
      )!;
      const addedUserPerm = userPermsAfter.rows.find(
        (row) => Number(row.permission_id) === permTwoId,
      )!;

      expect(Number(unchangedUserRole.created_by)).toBe(actorOneId);
      expect(String(unchangedUserRole.created_at)).toBe(
        String(userRoleBefore.rows[0]!.created_at),
      );
      expect(Number(addedUserRole.created_by)).toBe(actorTwoId);
      expect(Number(unchangedUserPerm.created_by)).toBe(actorOneId);
      expect(String(unchangedUserPerm.created_at)).toBe(
        String(userPermBefore.rows[0]!.created_at),
      );
      expect(Number(addedUserPerm.created_by)).toBe(actorTwoId);
    } finally {
      await db.execute(
        sql`delete from m_users where m_users_id = ${targetUserId}`,
      );
      await db.execute(
        sql`delete from m_roles where m_roles_id in (${roleOneId}, ${roleTwoId})`,
      );
      await db.execute(
        sql`delete from m_permissions where m_permissions_id in (${permOneId}, ${permTwoId})`,
      );
      await db.execute(
        sql`delete from m_users where m_users_id in (${actorOneId}, ${actorTwoId})`,
      );
    }
  });

  it('keeps recent revoked sessions while deleting expired and old revoked sessions', async () => {
    const suffix = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}`;
    const userId = await insertUser(`cleanup-edge-${suffix}`);
    try {
      const active = await sessions.createSession(userId, false);
      const expired = await sessions.createSession(userId, false);
      const recentRevoked = await sessions.createSession(userId, false);
      const oldRevoked = await sessions.createSession(userId, false);

      await db.execute(sql`
        update m_user_sessions
        set expires_at = now() - interval '1 hour'
        where m_user_sessions_id = ${expired.sessionId}
      `);
      await db.execute(sql`
        update m_user_sessions
        set revoked_at = now()
        where m_user_sessions_id = ${recentRevoked.sessionId}
      `);
      await db.execute(sql`
        update m_user_sessions
        set revoked_at = now() - interval '31 days'
        where m_user_sessions_id = ${oldRevoked.sessionId}
      `);

      const deleted = await sessions.deleteExpiredSessions();
      expect(deleted).toBeGreaterThanOrEqual(2);
      await expect(sessions.findById(active.sessionId)).resolves.toBeDefined();
      await expect(
        sessions.findById(recentRevoked.sessionId),
      ).resolves.toBeDefined();
      await expect(
        sessions.findById(expired.sessionId),
      ).resolves.toBeUndefined();
      await expect(
        sessions.findById(oldRevoked.sessionId),
      ).resolves.toBeUndefined();

      const expiredRefresh = await sessions.createSession(userId, false);
      await db.execute(sql`
        update m_user_sessions
        set expires_at = now() - interval '1 hour'
        where m_user_sessions_id = ${expiredRefresh.sessionId}
      `);
      await expect(
        sessions.rotateSession(expiredRefresh.refreshToken),
      ).rejects.toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
    } finally {
      await db.execute(sql`delete from m_users where m_users_id = ${userId}`);
    }
  });

  it('freshly applied migrations install pg_trgm and required expression/partial/trgm indexes', async () => {
    const extension = await db.execute<{ extname: string }>(sql`
      select extname from pg_extension where extname = 'pg_trgm'
    `);
    expect(extension.rows.map((row) => row.extname)).toEqual(['pg_trgm']);

    const indexes = await db.execute<{ indexname: string }>(sql`
      select indexname from pg_indexes where schemaname = 'public'
    `);
    const names = new Set(indexes.rows.map((row) => row.indexname));
    for (const expected of [
      'ux_users_username',
      'ux_users_email',
      'ux_roles_single_super_admin',
      'ux_products_code',
      'ux_role_permissions_role_permission',
      'ux_user_permissions_user_permission',
      'ux_user_roles_user_role',
      'ux_sessions_refresh_hash',
      'ix_products_name_trgm',
      'ix_users_username_trgm',
    ]) {
      expect(names.has(expected), expected).toBe(true);
    }
  });
});
