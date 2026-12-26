import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app-setup.js';

const RUN = Date.now().toString(36);
const ADMIN_PASSWORD = 'password';

function cookiePair(
  response: request.Response,
  name: string,
): string | undefined {
  const cookies = response.headers['set-cookie'] as unknown as
    string[] | undefined;
  if (!cookies) return undefined;
  for (const cookie of cookies) {
    const [pair] = cookie.split(';');
    if (pair?.startsWith(`${name}=`)) return pair;
  }
  return undefined;
}

function cookieHeader(...pairs: (string | undefined)[]): string {
  return pairs.filter((pair): pair is string => Boolean(pair)).join('; ');
}

function csrfHeaders(token: string): Record<string, string> {
  return {
    'X-Requested-With': 'XMLHttpRequest',
    'X-CSRF-Token': token,
  };
}

describe('RBAC and menu edge paths (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let cookies: string;
  let csrfToken: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;

    const csrf = await request(server).get('/api/auth/csrf').expect(200);
    let csrfCookie = cookiePair(csrf, 'csrf_token');
    let token = csrf.body.data.token as string;
    const login = await request(server)
      .post('/api/auth/login')
      .set('Cookie', csrfCookie!)
      .set(csrfHeaders(token))
      .send({ username: 'superadmin', password: ADMIN_PASSWORD })
      .expect(200);
    csrfCookie = cookiePair(login, 'csrf_token') ?? csrfCookie;
    token =
      cookiePair(login, 'csrf_token')?.slice('csrf_token='.length) ?? token;
    csrfToken = token;
    cookies = cookieHeader(
      csrfCookie,
      cookiePair(login, 'access_token'),
      cookiePair(login, 'refresh_token'),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('protects the super-admin role from deactivation and deletion', async () => {
    const roles = await request(server)
      .get('/api/roles')
      .query({ search: 'super-admin', per_page: 10 })
      .set('Cookie', cookies)
      .expect(200);
    const superRole = roles.body.data.find(
      (role: { is_super_admin: boolean }) => role.is_super_admin === true,
    ) as { m_roles_id: number } | undefined;
    expect(superRole).toBeDefined();

    const deactivate = await request(server)
      .patch(`/api/roles/${superRole!.m_roles_id}`)
      .set('Cookie', cookies)
      .set(csrfHeaders(csrfToken))
      .send({ is_active: false })
      .expect(409);
    expect(deactivate.body).toMatchObject({
      success: false,
      code: 'CONFLICT',
      message: 'The super-admin role cannot be deactivated.',
    });

    const remove = await request(server)
      .delete(`/api/roles/${superRole!.m_roles_id}`)
      .set('Cookie', cookies)
      .set(csrfHeaders(csrfToken))
      .expect(409);
    expect(remove.body).toMatchObject({
      success: false,
      code: 'CONFLICT',
      message: 'The super-admin role cannot be deleted.',
    });

    const show = await request(server)
      .get(`/api/roles/${superRole!.m_roles_id}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(show.body.data.is_active).toBe(true);
  });

  it('validates menu parent, permission, URL, uniqueness, and deactivation conflicts', async () => {
    const permissions = await request(server)
      .get('/api/permissions')
      .query({ search: 'dashboard.view' })
      .set('Cookie', cookies)
      .expect(200);
    const permissionId = permissions.body.data[0].m_permissions_id as number;

    const parent = await request(server)
      .post('/api/menus')
      .set('Cookie', cookies)
      .set(csrfHeaders(csrfToken))
      .send({
        code: `gap-parent-${RUN}`,
        name: `Gap Parent ${RUN}`,
        permission_id: permissionId,
        sort_order: 900,
      })
      .expect(201);
    const parentId = parent.body.data.m_menus_id as number;
    let childId: number | undefined;
    let tempPermissionId: number | undefined;
    try {
      const child = await request(server)
        .post('/api/menus')
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({
          code: `gap-child-${RUN}`,
          name: `Gap Child ${RUN}`,
          parent_id: parentId,
          permission_id: permissionId,
          sort_order: 0,
        })
        .expect(201);
      childId = child.body.data.m_menus_id as number;

      const deactivate = await request(server)
        .patch(`/api/menus/${parentId}`)
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({ is_active: false })
        .expect(409);
      expect(deactivate.body).toMatchObject({
        success: false,
        code: 'CONFLICT',
      });
      expect(deactivate.body.errors).toHaveProperty('is_active');

      const duplicateCode = await request(server)
        .post('/api/menus')
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({
          code: `gap-parent-${RUN}`,
          name: 'Duplicate',
          permission_id: permissionId,
          sort_order: 901,
        })
        .expect(409);
      expect(duplicateCode.body.code).toBe('CONFLICT');

      const missingParent = await request(server)
        .post('/api/menus')
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({
          code: `gap-missing-parent-${RUN}`,
          name: 'Missing Parent',
          parent_id: 999_999_999,
          permission_id: permissionId,
          sort_order: 0,
        })
        .expect(422);
      expect(missingParent.body.errors).toHaveProperty('parent_id');

      const missingPermission = await request(server)
        .post('/api/menus')
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({
          code: `gap-missing-perm-${RUN}`,
          name: 'Missing Permission',
          permission_id: 999_999_999,
          sort_order: 0,
        })
        .expect(422);
      expect(missingPermission.body.errors).toHaveProperty('permission_id');

      const invalidUrl = await request(server)
        .post('/api/menus')
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({
          code: `gap-url-${RUN}`,
          name: 'Invalid URL',
          url: '//evil.example.com',
          permission_id: permissionId,
          sort_order: 0,
        })
        .expect(422);
      expect(invalidUrl.body.errors).toHaveProperty('url');

      const selfParent = await request(server)
        .patch(`/api/menus/${childId}`)
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({ parent_id: childId })
        .expect(422);
      expect(selfParent.body.errors).toHaveProperty('parent_id');

      await request(server)
        .patch(`/api/menus/${childId}`)
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({ is_active: false })
        .expect(200);

      const inactiveParent = await request(server)
        .post('/api/menus')
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({
          code: `gap-under-inactive-${RUN}`,
          name: 'Under Inactive',
          parent_id: childId,
          permission_id: permissionId,
          sort_order: 0,
        })
        .expect(422);
      expect(inactiveParent.body.errors).toHaveProperty('parent_id');

      const tempPermission = await request(server)
        .post('/api/permissions')
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({
          code: `gap.perm.${RUN}`,
          name: 'Gap Permission',
          group_name: 'gap',
        })
        .expect(201);
      tempPermissionId = tempPermission.body.data.m_permissions_id as number;
      await request(server)
        .patch(`/api/permissions/${tempPermissionId}`)
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({ is_active: false })
        .expect(200);

      const inactivePermission = await request(server)
        .post('/api/menus')
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({
          code: `gap-inactive-perm-${RUN}`,
          name: 'Inactive Permission',
          permission_id: tempPermissionId,
          sort_order: 0,
        })
        .expect(422);
      expect(inactivePermission.body.errors).toHaveProperty('permission_id');
    } finally {
      const deleted = await request(server)
        .post('/api/menus/bulk-delete')
        .set('Cookie', cookies)
        .set(csrfHeaders(csrfToken))
        .send({ ids: [parentId] })
        .expect(200);
      expect(deleted.body.data.deleted).toBeGreaterThanOrEqual(1);
      if (tempPermissionId !== undefined) {
        await request(server)
          .delete(`/api/permissions/${tempPermissionId}`)
          .set('Cookie', cookies)
          .set(csrfHeaders(csrfToken))
          .expect(204);
      }
    }
  });
});
