import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app-setup.js';

const RUN = Date.now().toString(36);
const ADMIN_PASSWORD = 'password';

function headers(token: string) {
  return {
    'X-Requested-With': 'XMLHttpRequest',
    'X-CSRF-Token': token,
  };
}

function csrfTokenFrom(response: request.Response): string | undefined {
  const cookies = response.headers['set-cookie'] as unknown as
    string[] | undefined;
  const cookie = cookies?.find((value) => value.startsWith('csrf_token='));
  return cookie?.split(';')[0]?.slice('csrf_token='.length);
}

describe('API CRUD (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrfToken: string;
  let adminId: number;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    agent = request.agent(app.getHttpServer());

    const csrf = await agent.get('/api/auth/csrf').expect(200);
    csrfToken = csrf.body.data.token as string;

    const login = await agent
      .post('/api/auth/login')
      .set(headers(csrfToken))
      .send({ username: 'superadmin', password: ADMIN_PASSWORD })
      .expect(200);
    csrfToken = csrfTokenFrom(login) ?? csrfToken;
    adminId = login.body.data.user.m_users_id as number;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('products', () => {
    let productId = 0;
    const code = `prd-${RUN}`;
    const baseProduct = {
      brand: 'Indofood',
      category: 'Instant Food',
      unit: 'pcs',
      price: 12500,
      stock: 10,
    };

    it('creates a product', async () => {
      const res = await agent
        .post('/api/products')
        .set(headers(csrfToken))
        .send({ code, name: `Product ${RUN}`, ...baseProduct })
        .expect(201);
      expect(res.body.data.code).toBe(code);
      expect(res.body.data.updated_at).toBeNull();
      productId = res.body.data.m_products_id as number;
    });

    it('records audit request context', async () => {
      const requestId = `audit-${RUN}`;
      const created = await agent
        .post('/api/products')
        .set(headers(csrfToken))
        .set('X-Request-ID', requestId)
        .set('User-Agent', 'audit-test-agent')
        .send({
          code: `prd-audit-${RUN}`,
          name: `Audit ${RUN}`,
          brand: 'Indofood',
          category: 'Instant Food',
          unit: 'pcs',
          price: 1,
          stock: 1,
        })
        .expect(201);

      const auditDir = join(
        process.cwd(),
        process.env.AUDIT_LOG_DIR ?? 'storage/logs',
      );
      const auditFiles = (await readdir(auditDir))
        .filter((file) => file.endsWith('.log'))
        .sort();
      const lines = (
        await Promise.all(
          auditFiles.map((file) => readFile(join(auditDir, file), 'utf8')),
        )
      )
        .flatMap((content) => content.split('\n'))
        .filter(Boolean);

      const log = lines
        .map((line) => {
          const jsonStart = line.indexOf('{');
          return jsonStart >= 0 ? JSON.parse(line.slice(jsonStart)) : null;
        })
        .find(
          (entry) =>
            entry?.action === 'product.create' &&
            entry?.request_id === requestId,
        );

      expect(log).toBeDefined();
      expect(log?.handler).toBe('ProductsController@create');
      expect(log?.ip).toBeTruthy();
      expect(log?.user_agent).toBe('audit-test-agent');

      await agent
        .delete(`/api/products/${created.body.data.m_products_id}`)
        .set(headers(csrfToken))
        .expect(204);
    });

    it('rejects duplicate code with 409', async () => {
      const res = await agent
        .post('/api/products')
        .set(headers(csrfToken))
        .send({ code, name: 'Duplicate', ...baseProduct, price: 1, stock: 1 })
        .expect(409);
      expect(res.body.code).toBe('CONFLICT');
    });

    it('lists with search and pagination meta', async () => {
      const res = await agent
        .get(`/api/products?search=${code}&per_page=10`)
        .expect(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.meta.total).toBeGreaterThanOrEqual(1);
      expect(res.body.meta.current_page).toBe(1);
    });

    it('shows and updates the product', async () => {
      const show = await agent.get(`/api/products/${productId}`).expect(200);
      expect(show.body.data.m_products_id).toBe(productId);

      const update = await agent
        .patch(`/api/products/${productId}`)
        .set(headers(csrfToken))
        .send({ name: `Product Updated ${RUN}`, price: 15000, brand: 'Mayora' })
        .expect(200);
      expect(update.body.data.name).toBe(`Product Updated ${RUN}`);
      expect(update.body.data.price).toBe(15000);
      expect(update.body.data.updated_at).toEqual(expect.any(String));
      expect(update.body.data.brand).toBe('Mayora');
    });

    it('rejects null for required product fields and invalid price values', async () => {
      for (const payload of [
        { name: null },
        { brand: null },
        { category: null },
        { unit: null },
      ]) {
        const res = await agent
          .patch(`/api/products/${productId}`)
          .set(headers(csrfToken))
          .send(payload)
          .expect(422);
        expect(res.body.code).toBe('VALIDATION_ERROR');
      }

      const nullPrice = await agent
        .post('/api/products')
        .set(headers(csrfToken))
        .send({
          ...baseProduct,
          code: `prd-null-${RUN}`,
          name: 'Null price',
          price: null,
          stock: 1,
        })
        .expect(422);
      expect(nullPrice.body.code).toBe('VALIDATION_ERROR');

      await agent
        .post('/api/products')
        .set(headers(csrfToken))
        .send({
          ...baseProduct,
          code: `prd-dec-${RUN}`,
          name: 'Too many decimals',
          price: 1.999,
          stock: 1,
        })
        .expect(422);

      await agent
        .post('/api/products')
        .set(headers(csrfToken))
        .send({
          ...baseProduct,
          code: `prd-max-${RUN}`,
          name: 'Price overflow',
          price: 10_000_000_000_000,
          stock: 1,
        })
        .expect(422);

      // Integer overflow is a PostgreSQL 22003; the global filter maps it to 422.
      await agent
        .post('/api/products')
        .set(headers(csrfToken))
        .send({
          ...baseProduct,
          code: `prd-stock-${RUN}`,
          name: 'Stock overflow',
          price: 1,
          stock: 999_999_999_999,
        })
        .expect(422);
    });

    it('accepts null only for nullable description field', async () => {
      const res = await agent
        .patch(`/api/products/${productId}`)
        .set(headers(csrfToken))
        .send({ description: null })
        .expect(200);
      expect(res.body.data.description).toBeNull();
    });

    it('rejects an empty PATCH body with 422', async () => {
      const res = await agent
        .patch(`/api/products/${productId}`)
        .set(headers(csrfToken))
        .send({})
        .expect(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('rejects prototype keys used as filters', async () => {
      const filters = encodeURIComponent(
        JSON.stringify([{ id: 'constructor', value: 'x' }]),
      );
      const res = await agent
        .get(`/api/products?filters=${filters}`)
        .expect(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('supports the explicit in operator', async () => {
      const filters = encodeURIComponent(
        JSON.stringify([
          { id: 'is_active', value: { operator: 'in', value: [true] } },
        ]),
      );
      const res = await agent
        .get(`/api/products?filters=${filters}`)
        .expect(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(
        res.body.data.every(
          (row: { is_active: boolean }) => row.is_active === true,
        ),
      ).toBe(true);
    });

    it('returns 200 for product bulk-delete', async () => {
      const created = await agent
        .post('/api/products')
        .set(headers(csrfToken))
        .send({
          ...baseProduct,
          code: `prd-bulk-${RUN}`,
          name: `Bulk ${RUN}`,
          price: 1,
          stock: 1,
        })
        .expect(201);
      const res = await agent
        .post('/api/products/bulk-delete')
        .set(headers(csrfToken))
        .send({ ids: [created.body.data.m_products_id] })
        .expect(200);
      expect(res.body.data.deleted).toBe(1);
    });

    it('rejects invalid sort with 422', async () => {
      const res = await agent
        .get('/api/products?sort=password_hash')
        .expect(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('deletes the product and returns 404 afterwards', async () => {
      await agent
        .delete(`/api/products/${productId}`)
        .set(headers(csrfToken))
        .expect(204);
      await agent.get(`/api/products/${productId}`).expect(404);
    });
  });

  describe('users, roles, permissions, access', () => {
    let roleId = 0;
    let userId = 0;
    let permissionId = 0;
    const suffix = RUN;

    it('creates a role', async () => {
      const res = await agent
        .post('/api/roles')
        .set(headers(csrfToken))
        .send({ code: `role-${suffix}`, name: `Role ${suffix}` })
        .expect(201);
      roleId = res.body.data.m_roles_id as number;
    });

    it('rejects role delete while still assigned (409)', async () => {
      const user = await agent
        .post('/api/users')
        .set(headers(csrfToken))
        .send({
          name: `User ${suffix}`,
          username: `User_${suffix}`,
          password: 'Password123!',
          roles: [roleId],
        })
        .expect(201);
      userId = user.body.data.m_users_id as number;

      const res = await agent
        .delete(`/api/roles/${roleId}`)
        .set(headers(csrfToken))
        .expect(409);
      expect(res.body.code).toBe('CONFLICT');
    });

    it('does not assign the default role when roles is explicitly empty', async () => {
      const username = `norole_${suffix}`;
      const created = await agent
        .post('/api/users')
        .set(headers(csrfToken))
        .send({
          name: `No Role ${suffix}`,
          username,
          password: 'Password123!',
          roles: [],
        })
        .expect(201);
      expect(created.body.data.roles).toEqual([]);

      await agent
        .delete(`/api/users/${created.body.data.m_users_id}`)
        .set(headers(csrfToken))
        .expect(204);
    });

    it('shows user with roles and rejects self-delete', async () => {
      const show = await agent.get(`/api/users/${userId}`).expect(200);
      expect(show.body.data.username).toBe(`user_${suffix}`);

      const res = await agent
        .delete(`/api/users/${adminId}`)
        .set(headers(csrfToken))
        .expect(409);
      expect(res.body.code).toBe('CONFLICT');
    });

    it('bulk delete users is all-or-nothing when self is included', async () => {
      const res = await agent
        .post('/api/users/bulk-delete')
        .set(headers(csrfToken))
        .send({ ids: [userId, adminId] })
        .expect(409);
      expect(res.body.code).toBe('CONFLICT');

      await agent.get(`/api/users/${userId}`).expect(200);
    });

    it('bulk delete roles is all-or-nothing when a role is in use', async () => {
      const res = await agent
        .post('/api/roles/bulk-delete')
        .set(headers(csrfToken))
        .send({ ids: [roleId] })
        .expect(409);
      expect(res.body.code).toBe('CONFLICT');

      await agent.get(`/api/roles/${roleId}`).expect(200);
    });

    it('normalizes uppercase usernames and rejects null for required fields', async () => {
      const res = await agent
        .patch(`/api/users/${userId}`)
        .set(headers(csrfToken))
        .send({
          name: `User Updated ${suffix}`,
          username: `User_Updated.${suffix}`,
          is_active: true,
        })
        .expect(200);
      expect(res.body.data.name).toBe(`User Updated ${suffix}`);
      expect(res.body.data.username).toBe(`user_updated.${suffix}`);

      const list = await agent
        .get(`/api/users?search=user_updated.${suffix}`)
        .expect(200);
      expect(
        list.body.data.some(
          (row: { m_users_id: number }) => row.m_users_id === userId,
        ),
      ).toBe(true);

      for (const payload of [
        { name: null },
        { username: null },
        { password: null },
        { roles: null },
        { is_active: null },
      ]) {
        const invalid = await agent
          .patch(`/api/users/${userId}`)
          .set(headers(csrfToken))
          .send(payload)
          .expect(422);
        expect(invalid.body.code).toBe('VALIDATION_ERROR');
      }

      const emailCleared = await agent
        .patch(`/api/users/${userId}`)
        .set(headers(csrfToken))
        .send({ email: null })
        .expect(200);
      expect(emailCleared.body.data.email).toBeNull();
    });

    it('creates a permission and assigns it via role-permissions', async () => {
      const perm = await agent
        .post('/api/permissions')
        .set(headers(csrfToken))
        .send({
          code: `perm.${suffix}`,
          name: `Permission ${suffix}`,
          group_name: 'test',
        })
        .expect(201);
      permissionId = perm.body.data.m_permissions_id as number;

      const me = await agent.get('/api/auth/me').expect(200);
      expect(me.body.data.permissions).toContain(`perm.${suffix}`);

      const list = await agent.get('/api/role-permissions').expect(200);
      const roleEntry = list.body.data.find(
        (row: { m_roles_id: number }) => row.m_roles_id === roleId,
      );
      expect(roleEntry).toBeTruthy();

      const update = await agent
        .put(`/api/role-permissions/${roleId}`)
        .set(headers(csrfToken))
        .send({ permissions: [permissionId] })
        .expect(200);
      expect(update.body.data.permission_ids).toContain(permissionId);
    });

    it('rejects permission delete while assigned to a role (409)', async () => {
      const res = await agent
        .delete(`/api/permissions/${permissionId}`)
        .set(headers(csrfToken))
        .expect(409);
      expect(res.body.code).toBe('CONFLICT');
    });

    it('bulk delete permissions is all-or-nothing when a permission is in use', async () => {
      const res = await agent
        .post('/api/permissions/bulk-delete')
        .set(headers(csrfToken))
        .send({ ids: [permissionId] })
        .expect(409);
      expect(res.body.code).toBe('CONFLICT');

      const list = await agent
        .get(`/api/permissions?search=perm.${suffix}`)
        .expect(200);
      expect(
        list.body.data.some(
          (row: { m_permissions_id: number }) =>
            row.m_permissions_id === permissionId,
        ),
      ).toBe(true);
    });

    it('rejects null required permission fields and accepts nullable description', async () => {
      for (const payload of [
        { name: null },
        { group_name: null },
        { is_active: null },
        { code: `perm.renamed.${suffix}` },
      ]) {
        const invalid = await agent
          .patch(`/api/permissions/${permissionId}`)
          .set(headers(csrfToken))
          .send(payload)
          .expect(422);
        expect(invalid.body.code).toBe('VALIDATION_ERROR');
      }

      const metadata = await agent
        .patch(`/api/permissions/${permissionId}`)
        .set(headers(csrfToken))
        .send({ description: null })
        .expect(200);
      expect(metadata.body.data.description).toBeNull();
    });

    it('rejects super-admin role permission changes (409)', async () => {
      const list = await agent.get('/api/role-permissions').expect(200);
      const superRole = list.body.data.find(
        (row: { is_super_admin: boolean }) => row.is_super_admin,
      );
      expect(superRole).toBeTruthy();
      const res = await agent
        .put(`/api/role-permissions/${superRole.m_roles_id}`)
        .set(headers(csrfToken))
        .send({ permissions: [] })
        .expect(409);
      expect(res.body.code).toBe('CONFLICT');
    });

    it('rejects null required role fields, immutable code, and accepts a nullable description', async () => {
      for (const payload of [
        { name: null },
        { is_active: null },
        { code: `role-renamed-${suffix}` },
      ]) {
        const invalid = await agent
          .patch(`/api/roles/${roleId}`)
          .set(headers(csrfToken))
          .send(payload)
          .expect(422);
        expect(invalid.body.code).toBe('VALIDATION_ERROR');
      }

      const description = await agent
        .patch(`/api/roles/${roleId}`)
        .set(headers(csrfToken))
        .send({ description: null })
        .expect(200);
      expect(description.body.data.description).toBeNull();
    });

    it('accepts description filters and joined user-access filters', async () => {
      await agent
        .get('/api/roles')
        .query({
          filters: JSON.stringify([
            { id: 'description', value: { operator: 'notBlank' } },
          ]),
        })
        .expect(200);

      await agent
        .get('/api/permissions')
        .query({
          filters: JSON.stringify([
            { id: 'description', value: { operator: 'blank' } },
          ]),
        })
        .expect(200);

      await agent
        .get('/api/user-access')
        .query({
          filters: JSON.stringify([
            { id: 'roles', value: { operator: 'contains', value: 'admin' } },
          ]),
        })
        .expect(200);

      await agent
        .get('/api/user-access')
        .query({
          filters: JSON.stringify([
            { id: 'direct_permissions', value: { operator: 'gte', value: 0 } },
          ]),
        })
        .expect(200);
    });

    it('lists user-access and sets direct permissions', async () => {
      const all = await agent.get('/api/user-access?per_page=100').expect(200);
      const superEntry = all.body.data.find(
        (row: { username: string }) => row.username === 'superadmin',
      );
      expect(superEntry?.effective_permissions.length ?? 0).toBeGreaterThan(0);

      const list = await agent
        .get(`/api/user-access?search=user_updated.${suffix}`)
        .expect(200);
      const entry = list.body.data.find(
        (row: { m_users_id: number }) => row.m_users_id === userId,
      );
      expect(entry).toBeTruthy();
      expect(entry).not.toHaveProperty('phone');
      expect(entry).not.toHaveProperty('address');
      expect(entry).not.toHaveProperty('last_login_at');
      expect(entry).not.toHaveProperty('created_at');
      expect(entry).not.toHaveProperty('updated_at');
      expect(
        entry.roles.some(
          (role: { m_roles_id: number }) => role.m_roles_id === roleId,
        ),
      ).toBe(true);

      const update = await agent
        .put(`/api/user-access/${userId}`)
        .set(headers(csrfToken))
        .send({ roles: [roleId], direct_permissions: [permissionId] })
        .expect(200);
      expect(update.body.data.direct_permission_ids).toContain(permissionId);
      expect(update.body.data.effective_permissions).toContain(
        `perm.${suffix}`,
      );
    });

    it('cleans up: unassign permission, delete permission, user, role', async () => {
      await agent
        .put(`/api/user-access/${userId}`)
        .set(headers(csrfToken))
        .send({ roles: [], direct_permissions: [] })
        .expect(200);
      await agent
        .put(`/api/role-permissions/${roleId}`)
        .set(headers(csrfToken))
        .send({ permissions: [] })
        .expect(200);
      await agent
        .delete(`/api/permissions/${permissionId}`)
        .set(headers(csrfToken))
        .expect(204);

      await agent
        .delete(`/api/users/${userId}`)
        .set(headers(csrfToken))
        .expect(204);
      await agent
        .delete(`/api/roles/${roleId}`)
        .set(headers(csrfToken))
        .expect(204);
    });
  });

  describe('menus', () => {
    let parentId = 0;
    let childIds: number[] = [];

    it('returns menu tree', async () => {
      const res = await agent.get('/api/menus/tree').expect(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('creates parent and children, updates, reorders, deletes subtree', async () => {
      const permRes = await agent
        .get('/api/permissions?search=dashboard.view')
        .expect(200);
      const permissionId = permRes.body.data[0].m_permissions_id as number;

      const missingRequired = await agent
        .post('/api/menus')
        .set(headers(csrfToken))
        .send({
          code: `menu-invalid-${RUN}`,
          name: `Menu Invalid ${RUN}`,
        })
        .expect(422);
      expect(missingRequired.body.code).toBe('VALIDATION_ERROR');

      const parent = await agent
        .post('/api/menus')
        .set(headers(csrfToken))
        .send({
          code: `menu-p-${RUN}`,
          name: `Menu Parent ${RUN}`,
          parent_id: null,
          permission_id: permissionId,
          sort_order: 900,
        })
        .expect(201);
      parentId = parent.body.data.m_menus_id as number;

      for (const [index, name] of ['Child A', 'Child B'].entries()) {
        const child = await agent
          .post('/api/menus')
          .set(headers(csrfToken))
          .send({
            code: `menu-c${index}-${RUN}`,
            name: `${name} ${RUN}`,
            parent_id: parentId,
            permission_id: permissionId,
            sort_order: index,
          })
          .expect(201);
        childIds.push(child.body.data.m_menus_id as number);
      }

      const update = await agent
        .patch(`/api/menus/${childIds[0]}`)
        .set(headers(csrfToken))
        .send({ name: `Child A Updated ${RUN}`, is_active: true })
        .expect(200);
      expect(update.body.data.name).toBe(`Child A Updated ${RUN}`);

      for (const payload of [
        { name: null },
        { permission_id: null },
        { sort_order: null },
      ]) {
        const invalid = await agent
          .patch(`/api/menus/${childIds[0]}`)
          .set(headers(csrfToken))
          .send(payload)
          .expect(422);
        expect(invalid.body.code).toBe('VALIDATION_ERROR');
      }

      const nullableUrl = await agent
        .patch(`/api/menus/${childIds[0]}`)
        .set(headers(csrfToken))
        .send({ url: null, icon: null })
        .expect(200);
      expect(nullableUrl.body.data.url).toBeNull();
      expect(nullableUrl.body.data.icon).toBeNull();

      for (const items of [
        [{}],
        [null],
        [
          { id: childIds[0], sort_order: 1 },
          { id: childIds[0], sort_order: 2 },
        ],
      ]) {
        const invalid = await agent
          .put('/api/menus/reorder')
          .set(headers(csrfToken))
          .send({ items })
          .expect(422);
        expect(invalid.body.code).toBe('VALIDATION_ERROR');
      }

      await agent
        .put('/api/menus/reorder')
        .set(headers(csrfToken))
        .send({
          items: [
            { id: childIds[1], sort_order: 0 },
            { id: childIds[0], sort_order: 1 },
          ],
        })
        .expect(204);

      const deleted = await agent
        .post('/api/menus/bulk-delete')
        .set(headers(csrfToken))
        .send({ ids: [parentId] })
        .expect(200);
      expect(deleted.body.data.deleted).toBe(3);

      const tree = await agent.get('/api/menus/tree').expect(200);
      const flat = JSON.stringify(tree.body.data);
      expect(flat).not.toContain(`menu-p-${RUN}`);
    });

    it('keeps an ancestor group when only its child permission is held', async () => {
      const parentPermission = await agent
        .get('/api/permissions?search=settings.menus.view')
        .expect(200);
      const childPermission = await agent
        .get('/api/permissions?search=dashboard.view')
        .expect(200);

      const parent = await agent
        .post('/api/menus')
        .set(headers(csrfToken))
        .send({
          code: `menu-anc-p-${RUN}`,
          name: `Ancestor Parent ${RUN}`,
          permission_id: parentPermission.body.data[0]
            .m_permissions_id as number,
          sort_order: 800,
        })
        .expect(201);
      const parentId = parent.body.data.m_menus_id as number;

      await agent
        .post('/api/menus')
        .set(headers(csrfToken))
        .send({
          code: `menu-anc-c-${RUN}`,
          name: `Ancestor Child ${RUN}`,
          url: `/ancestor-${RUN}`,
          parent_id: parentId,
          permission_id: childPermission.body.data[0]
            .m_permissions_id as number,
          sort_order: 0,
        })
        .expect(201);

      try {
        const userAgent = request.agent(app.getHttpServer());
        const csrf = await userAgent.get('/api/auth/csrf').expect(200);
        const userCsrf = csrf.body.data.token as string;
        await userAgent
          .post('/api/auth/login')
          .set(headers(userCsrf))
          .send({ username: 'user', password: ADMIN_PASSWORD })
          .expect(200);

        const me = await userAgent.get('/api/auth/me').expect(200);
        const flat = JSON.stringify(me.body.data.menus);
        expect(flat).toContain(`menu-anc-p-${RUN}`);
        expect(flat).toContain(`menu-anc-c-${RUN}`);
      } finally {
        await agent
          .post('/api/menus/bulk-delete')
          .set(headers(csrfToken))
          .send({ ids: [parentId] })
          .expect(200);
      }
    });

    it('rejects menu cycle (422)', async () => {
      const permRes = await agent
        .get('/api/permissions?search=dashboard.view')
        .expect(200);
      const permissionId = permRes.body.data[0].m_permissions_id as number;

      const a = await agent
        .post('/api/menus')
        .set(headers(csrfToken))
        .send({
          code: `menu-a-${RUN}`,
          name: `Menu A ${RUN}`,
          permission_id: permissionId,
          sort_order: 901,
        })
        .expect(201);
      const b = await agent
        .post('/api/menus')
        .set(headers(csrfToken))
        .send({
          code: `menu-b-${RUN}`,
          name: `Menu B ${RUN}`,
          parent_id: a.body.data.m_menus_id,
          permission_id: permissionId,
          sort_order: 0,
        })
        .expect(201);

      const res = await agent
        .patch(`/api/menus/${a.body.data.m_menus_id}`)
        .set(headers(csrfToken))
        .send({ parent_id: b.body.data.m_menus_id })
        .expect(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');

      await agent
        .post('/api/menus/bulk-delete')
        .set(headers(csrfToken))
        .send({ ids: [a.body.data.m_menus_id, b.body.data.m_menus_id] })
        .expect(200);
    });
  });

  describe('dashboard and auth context', () => {
    it('returns dashboard summary', async () => {
      const res = await agent.get('/api/dashboard/summary').expect(200);
      expect(res.body.data.products.total).toBeGreaterThanOrEqual(0);
      expect(res.body.data.users.total).toBeGreaterThanOrEqual(3);
      expect(res.body.data.roles.active).toBeGreaterThanOrEqual(0);
      expect(res.body.data.permissions.active).toBeGreaterThanOrEqual(0);
      expect(res.body.data.menus.active).toBeGreaterThanOrEqual(0);
    });

    it('tracks inactive roles in dashboard totals and active counts', async () => {
      const before = await agent.get('/api/dashboard/summary').expect(200);
      const created = await agent
        .post('/api/roles')
        .set(headers(csrfToken))
        .send({ code: `dash-${RUN}`, name: `Dashboard Role ${RUN}` })
        .expect(201);
      const roleId = created.body.data.m_roles_id as number;

      const afterCreate = await agent.get('/api/dashboard/summary').expect(200);
      expect(afterCreate.body.data.roles.total).toBe(
        before.body.data.roles.total + 1,
      );
      expect(afterCreate.body.data.roles.active).toBe(
        before.body.data.roles.active + 1,
      );

      await agent
        .patch(`/api/roles/${roleId}`)
        .set(headers(csrfToken))
        .send({ is_active: false })
        .expect(200);

      const afterDeactivate = await agent
        .get('/api/dashboard/summary')
        .expect(200);
      expect(afterDeactivate.body.data.roles.total).toBe(
        before.body.data.roles.total + 1,
      );
      expect(afterDeactivate.body.data.roles.active).toBe(
        before.body.data.roles.active,
      );

      await agent
        .delete(`/api/roles/${roleId}`)
        .set(headers(csrfToken))
        .expect(204);
    });

    it('auth/me returns user, permissions, menus', async () => {
      const res = await agent.get('/api/auth/me').expect(200);
      expect(res.body.data.user.username).toBe('superadmin');
      expect(res.body.data.permissions.length).toBeGreaterThan(0);
      expect(res.body.data.menus.length).toBeGreaterThan(0);
    });
  });

  describe('security and query regressions', () => {
    it('prunes inactive menus when include_inactive=false', async () => {
      const permRes = await agent
        .get('/api/permissions?search=dashboard.view')
        .expect(200);
      const permissionId = permRes.body.data[0].m_permissions_id as number;

      const parent = await agent
        .post('/api/menus')
        .set(headers(csrfToken))
        .send({
          code: `menu-vis-p-${RUN}`,
          name: `Visible Parent ${RUN}`,
          permission_id: permissionId,
          sort_order: 902,
        })
        .expect(201);
      const parentId = parent.body.data.m_menus_id as number;
      await agent
        .post('/api/menus')
        .set(headers(csrfToken))
        .send({
          code: `menu-vis-c-${RUN}`,
          name: `Hidden Child ${RUN}`,
          url: `/hidden-${RUN}`,
          parent_id: parentId,
          permission_id: permissionId,
          sort_order: 0,
          is_active: false,
        })
        .expect(201);

      const activeOnly = await agent
        .get('/api/menus/tree?include_inactive=false')
        .expect(200);
      expect(JSON.stringify(activeOnly.body.data)).toContain(
        `menu-vis-p-${RUN}`,
      );
      expect(JSON.stringify(activeOnly.body.data)).not.toContain(
        `menu-vis-c-${RUN}`,
      );

      const withInactive = await agent
        .get('/api/menus/tree?include_inactive=true')
        .expect(200);
      expect(JSON.stringify(withInactive.body.data)).toContain(
        `menu-vis-c-${RUN}`,
      );

      await agent
        .post('/api/menus/bulk-delete')
        .set(headers(csrfToken))
        .send({ ids: [parentId] })
        .expect(200);
    });

    it('handles empty DataTable params, typed filter 422 errors, and EXISTS role filters', async () => {
      await agent
        .get('/api/products?page=&per_page=&search=&sort=&dir=&filters=')
        .expect(200);

      const badIntFilter = await agent
        .get('/api/products')
        .query({
          filters: JSON.stringify([
            { id: 'stock', value: { operator: 'gt', value: 'abc' } },
          ]),
        })
        .expect(422);
      expect(badIntFilter.body.code).toBe('VALIDATION_ERROR');
      expect(badIntFilter.body.errors).toHaveProperty('filters');

      const withSuperRole = await agent
        .get('/api/user-access')
        .query({
          per_page: 100,
          filters: JSON.stringify([
            { id: 'roles', value: { operator: 'in', value: ['super-admin'] } },
          ]),
        })
        .expect(200);
      expect(
        withSuperRole.body.data.some(
          (row: { username: string }) => row.username === 'superadmin',
        ),
      ).toBe(true);

      const withoutSuperRole = await agent
        .get('/api/user-access')
        .query({
          per_page: 100,
          filters: JSON.stringify([
            {
              id: 'roles',
              value: { operator: 'notIn', value: ['super-admin'] },
            },
          ]),
        })
        .expect(200);
      expect(
        withoutSuperRole.body.data.some(
          (row: { username: string }) => row.username === 'superadmin',
        ),
      ).toBe(false);
    });

    it('prevents the last super-admin from stripping its own role (409)', async () => {
      const res = await agent
        .put(`/api/user-access/${adminId}`)
        .set(headers(csrfToken))
        .send({ roles: [], direct_permissions: [] })
        .expect(409);
      expect(res.body.code).toBe('CONFLICT');

      const me = await agent.get('/api/auth/me').expect(200);
      expect(me.body.data.user.username).toBe('superadmin');
    });

    it('prevents non-super-admins from modifying, deleting, or revoking super-admin accounts (403)', async () => {
      const adminAgent = request.agent(app.getHttpServer());
      const csrf = await adminAgent.get('/api/auth/csrf').expect(200);
      let token = csrf.body.data.token as string;
      const adminLogin = await adminAgent
        .post('/api/auth/login')
        .set(headers(token))
        .send({ username: 'admin', password: ADMIN_PASSWORD })
        .expect(200);
      token = csrfTokenFrom(adminLogin) ?? token;

      const accessRes = await adminAgent
        .put(`/api/user-access/${adminId}`)
        .set(headers(token))
        .send({ roles: [], direct_permissions: [] })
        .expect(403);
      expect(accessRes.body.message).toContain('super-admin');

      const updateRes = await adminAgent
        .patch(`/api/users/${adminId}`)
        .set(headers(token))
        .send({ name: 'Hijacked Admin' })
        .expect(403);
      expect(updateRes.body.code).toBe('FORBIDDEN');
      expect(updateRes.body.message).toContain('super-admin');

      const permsRes = await agent
        .get('/api/permissions?search=settings.users.delete')
        .expect(200);
      const deletePerm = permsRes.body.data.find(
        (row: { code: string }) => row.code === 'settings.users.delete',
      ) as { m_permissions_id: number } | undefined;
      expect(deletePerm).toBeDefined();

      const tempRoleRes = await agent
        .post('/api/roles')
        .set(headers(csrfToken))
        .send({ code: `usrdel.${RUN}`, name: `User Deleter ${RUN}` })
        .expect(201);
      const tempRoleId = tempRoleRes.body.data.m_roles_id as number;
      await agent
        .put(`/api/role-permissions/${tempRoleId}`)
        .set(headers(csrfToken))
        .send({ permissions: [deletePerm!.m_permissions_id] })
        .expect(200);

      const tempUserRes = await agent
        .post('/api/users')
        .set(headers(csrfToken))
        .send({
          name: `Temp Deleter ${RUN}`,
          username: `tempdel_${RUN}`,
          password: 'Password123!',
          roles: [tempRoleId],
        })
        .expect(201);
      const tempUserId = tempUserRes.body.data.m_users_id as number;

      try {
        const tempAgent = request.agent(app.getHttpServer());
        const tempCsrf = await tempAgent.get('/api/auth/csrf').expect(200);
        let tempToken = tempCsrf.body.data.token as string;
        const tempLogin = await tempAgent
          .post('/api/auth/login')
          .set(headers(tempToken))
          .send({ username: `tempdel_${RUN}`, password: 'Password123!' })
          .expect(200);
        tempToken = csrfTokenFrom(tempLogin) ?? tempToken;

        const delRes = await tempAgent
          .delete(`/api/users/${adminId}`)
          .set(headers(tempToken))
          .expect(403);
        expect(delRes.body.code).toBe('FORBIDDEN');
        expect(delRes.body.message).toContain('super-admin');
      } finally {
        await agent
          .delete(`/api/users/${tempUserId}`)
          .set(headers(csrfToken))
          .expect(204);
        await agent
          .delete(`/api/roles/${tempRoleId}`)
          .set(headers(csrfToken))
          .expect(204);
      }
    });
  });
});
