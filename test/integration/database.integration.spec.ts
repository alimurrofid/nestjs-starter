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
import { SessionService } from '../../src/modules/auth/session.service.js';
import { TokenService } from '../../src/modules/auth/token.service.js';
import { MenusService } from '../../src/modules/menus/menus.service.js';
import { MenuService } from '../../src/modules/rbac/menu.service.js';
import type { PermissionService } from '../../src/modules/rbac/permission.service.js';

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
});
