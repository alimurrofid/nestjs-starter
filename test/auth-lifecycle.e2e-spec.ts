import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app-setup.js';
import { DatabaseService } from './../src/database/database.service.js';
import { users } from './../src/database/schema/index.js';
import { PasswordService } from './../src/modules/auth/password.service.js';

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
    if (pair?.startsWith(`${name}=`)) {
      return pair;
    }
  }
  return undefined;
}

function cookieHeader(...pairs: (string | undefined)[]): string {
  return pairs.filter((pair): pair is string => Boolean(pair)).join('; ');
}

function csrfTokenFrom(response: request.Response): string | undefined {
  return cookiePair(response, 'csrf_token')?.slice('csrf_token='.length);
}

function csrfHeaders(token: string): Record<string, string> {
  return {
    'X-Requested-With': 'XMLHttpRequest',
    'X-CSRF-Token': token,
  };
}

describe('Auth lifecycle (e2e)', () => {
  let app: INestApplication;
  let server: Server;

  async function fetchCsrf(): Promise<{ cookie: string; token: string }> {
    const response = await request(server).get('/api/auth/csrf').expect(200);
    const cookie = cookiePair(response, 'csrf_token');
    expect(cookie).toBeTruthy();
    return { cookie: cookie!, token: response.body.data.token as string };
  }

  async function loginUser(username: string, password: string) {
    const csrf = await fetchCsrf();
    const response = await request(server)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set(csrfHeaders(csrf.token))
      .send({ username, password })
      .expect(200);
    return {
      csrfCookie: cookiePair(response, 'csrf_token') ?? csrf.cookie,
      csrfToken: csrfTokenFrom(response) ?? csrf.token,
      accessCookie: cookiePair(response, 'access_token'),
      refreshCookie: cookiePair(response, 'refresh_token'),
    };
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    await app.close();
  });

  it('rotates refresh token and rejects reuse of the old token', async () => {
    const csrfRes = await request(server).get('/api/auth/csrf').expect(200);
    let csrfCookie = cookiePair(csrfRes, 'csrf_token');
    let csrfToken = csrfRes.body.data.token as string;
    expect(csrfCookie).toBeTruthy();

    const loginRes = await request(server)
      .post('/api/auth/login')
      .set('Cookie', csrfCookie!)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', csrfToken)
      .send({ username: 'superadmin', password: ADMIN_PASSWORD })
      .expect(200);

    csrfCookie = cookiePair(loginRes, 'csrf_token') ?? csrfCookie;
    csrfToken = csrfTokenFrom(loginRes) ?? csrfToken;
    const accessCookie = cookiePair(loginRes, 'access_token');
    const refreshCookie = cookiePair(loginRes, 'refresh_token');
    expect(accessCookie).toBeTruthy();
    expect(refreshCookie).toBeTruthy();

    const sessionCookies = cookieHeader(
      csrfCookie,
      accessCookie,
      refreshCookie,
    );

    const me = await request(server)
      .get('/api/auth/me')
      .set('Cookie', sessionCookies)
      .expect(200);
    expect(me.body.data.user.username).toBe('superadmin');

    const refreshRes = await request(server)
      .post('/api/auth/refresh')
      .set('Cookie', sessionCookies)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', csrfToken)
      .expect(200);

    const newAccessCookie = cookiePair(refreshRes, 'access_token');
    const newRefreshCookie = cookiePair(refreshRes, 'refresh_token');
    expect(newRefreshCookie).toBeTruthy();
    expect(newRefreshCookie).not.toBe(refreshCookie);

    const rotatedCookies = cookieHeader(
      csrfCookie,
      newAccessCookie,
      newRefreshCookie,
    );
    const meAfter = await request(server)
      .get('/api/auth/me')
      .set('Cookie', rotatedCookies)
      .expect(200);
    expect(meAfter.body.data.user.username).toBe('superadmin');

    // Reuse the OLD refresh token: must be rejected and revoke the family.
    const reuse = await request(server)
      .post('/api/auth/refresh')
      .set('Cookie', sessionCookies)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', csrfToken)
      .expect(401);
    expect(reuse.body.success).toBe(false);

    await request(server)
      .get('/api/auth/me')
      .set('Cookie', rotatedCookies)
      .expect(401);
  });

  it('revokes the active session on logout with an access token only', async () => {
    const session = await loginUser('superadmin', ADMIN_PASSWORD);
    const accessOnlyCookies = cookieHeader(
      session.csrfCookie,
      session.accessCookie,
    );

    await request(server)
      .post('/api/auth/logout')
      .set('Cookie', accessOnlyCookies)
      .set(csrfHeaders(session.csrfToken))
      .expect(204);

    const me = await request(server)
      .get('/api/auth/me')
      .set('Cookie', accessOnlyCookies)
      .expect(401);
    expect(me.body.code).toBe('TOKEN_REVOKED');
  });

  it('rate limits login attempts per normalized username', async () => {
    const csrfRes = await request(server).get('/api/auth/csrf').expect(200);
    const csrfCookie = cookiePair(csrfRes, 'csrf_token');
    const csrfToken = csrfRes.body.data.token as string;

    const username = `ratelimit-${RUN}`;
    const statuses: number[] = [];
    let retryAfter: string | undefined;
    let limitedBody: { code?: string } | undefined;
    for (let attempt = 0; attempt < 7; attempt += 1) {
      const variant = attempt % 2 === 0 ? username : username.toUpperCase();
      const res = await request(server)
        .post('/api/auth/login')
        .set('Cookie', csrfCookie!)
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('X-CSRF-Token', csrfToken)
        .send({ username: variant, password: 'WrongPassword123!' });
      statuses.push(res.status);
      if (res.status === 429 && retryAfter === undefined) {
        retryAfter = res.headers['retry-after'] as string | undefined;
        limitedBody = res.body as { code?: string };
      }
    }

    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
    expect(statuses[6]).toBe(429);
    expect(retryAfter).toBeDefined();
    expect(limitedBody?.code).toBe('RATE_LIMITED');
  });

  it('returns generic 401 while an account is temporarily locked', async () => {
    const db = app.get(DatabaseService).db;
    const username = `locked-${RUN}`;
    const [lockedUser] = await db
      .insert(users)
      .values({
        name: `Locked User ${RUN}`,
        username,
        passwordHash: await app.get(PasswordService).hash(ADMIN_PASSWORD),
        passwordChangedAt: new Date(),
      })
      .returning({ id: users.id });

    try {
      await db
        .update(users)
        .set({
          lockedUntil: new Date(Date.now() + 60_000),
          failedLoginAttempts: 0,
        })
        .where(eq(users.id, lockedUser.id));

      const csrfRes = await request(server).get('/api/auth/csrf').expect(200);
      const csrfCookie = cookiePair(csrfRes, 'csrf_token');
      const csrfToken = csrfRes.body.data.token as string;

      const response = await request(server)
        .post('/api/auth/login')
        .set('Cookie', csrfCookie!)
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('X-CSRF-Token', csrfToken)
        .send({ username, password: ADMIN_PASSWORD });

      expect(response.status).toBe(401);
      expect(response.body.code).toBe('UNAUTHENTICATED');
      expect(response.body.message).toBe('Invalid username or password.');
      expect(response.headers['retry-after']).toBeUndefined();
    } finally {
      await db.delete(users).where(eq(users.id, lockedUser.id));
    }
  });

  it('keeps logout idempotent without an access token', async () => {
    const csrfRes = await request(server).get('/api/auth/csrf').expect(200);
    let csrfCookie = cookiePair(csrfRes, 'csrf_token');
    let csrfToken = csrfRes.body.data.token as string;

    const login = await request(server)
      .post('/api/auth/login')
      .set('Cookie', csrfCookie!)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', csrfToken)
      .send({ username: 'superadmin', password: ADMIN_PASSWORD })
      .expect(200);

    csrfCookie = cookiePair(login, 'csrf_token') ?? csrfCookie;
    csrfToken = csrfTokenFrom(login) ?? csrfToken;
    const refreshCookie = cookiePair(login, 'refresh_token');
    const cookiesWithoutAccess = cookieHeader(csrfCookie, refreshCookie);

    const logout = await request(server)
      .post('/api/auth/logout')
      .set('Cookie', cookiesWithoutAccess)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', csrfToken)
      .expect(204);
    expect(logout.text).toBe('');

    const refreshAfterLogout = await request(server)
      .post('/api/auth/refresh')
      .set('Cookie', cookiesWithoutAccess)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', csrfToken)
      .expect(401);
    expect(refreshAfterLogout.body.code).toBe('TOKEN_REVOKED');

    await request(server)
      .post('/api/auth/logout')
      .set('Cookie', csrfCookie!)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', csrfToken)
      .expect(204);
  });

  it('keeps the current session active and rotates it on password change', async () => {
    const admin = await loginUser('superadmin', ADMIN_PASSWORD);
    const adminCookies = cookieHeader(
      admin.csrfCookie,
      admin.accessCookie,
      admin.refreshCookie,
    );
    const username = `pwd_${RUN}`;
    const initialPassword = 'InitialPass123!';
    const newPassword = 'NewPassword123!';

    const created = await request(server)
      .post('/api/users')
      .set('Cookie', adminCookies)
      .set(csrfHeaders(admin.csrfToken))
      .send({
        name: `Password User ${RUN}`,
        username,
        password: initialPassword,
      })
      .expect(201);
    const userId = created.body.data.m_users_id as number;

    try {
      const passwordUser = await loginUser(username, initialPassword);
      const userCookies = cookieHeader(
        passwordUser.csrfCookie,
        passwordUser.accessCookie,
        passwordUser.refreshCookie,
      );

      const emptyProfile = await request(server)
        .patch('/api/auth/profile')
        .set('Cookie', userCookies)
        .set(csrfHeaders(passwordUser.csrfToken))
        .send({})
        .expect(422);
      expect(emptyProfile.body.code).toBe('VALIDATION_ERROR');

      const nullName = await request(server)
        .patch('/api/auth/profile')
        .set('Cookie', userCookies)
        .set(csrfHeaders(passwordUser.csrfToken))
        .send({ name: null })
        .expect(422);
      expect(nullName.body.code).toBe('VALIDATION_ERROR');

      await request(server)
        .patch('/api/auth/profile')
        .set('Cookie', userCookies)
        .set(csrfHeaders(passwordUser.csrfToken))
        .send({ email: null, phone: null, address: null })
        .expect(200);

      const profileUsername = `Pwd_User.${RUN}`;
      const profileUpdate = await request(server)
        .patch('/api/auth/profile')
        .set('Cookie', userCookies)
        .set(csrfHeaders(passwordUser.csrfToken))
        .send({ username: profileUsername })
        .expect(200);
      expect(profileUpdate.body.data.username).toBe(
        profileUsername.toLowerCase(),
      );

      const changed = await request(server)
        .put('/api/auth/password')
        .set('Cookie', userCookies)
        .set(csrfHeaders(passwordUser.csrfToken))
        .send({
          current_password: initialPassword,
          password: newPassword,
          password_confirmation: newPassword,
        })
        .expect(204);

      const rotatedAccess = cookiePair(changed, 'access_token');
      const rotatedRefresh = cookiePair(changed, 'refresh_token');
      expect(rotatedRefresh).toBeTruthy();
      expect(rotatedRefresh).not.toBe(passwordUser.refreshCookie);

      const rotatedCookies = cookieHeader(
        passwordUser.csrfCookie,
        rotatedAccess,
        rotatedRefresh,
      );
      const me = await request(server)
        .get('/api/auth/me')
        .set('Cookie', rotatedCookies)
        .expect(200);
      expect(me.body.data.user.username).toBe(profileUsername.toLowerCase());

      // The old refresh token is now revoked/replaced, so reuse must be
      // detected as TOKEN_REVOKED and revoke the whole family.
      const reuse = await request(server)
        .post('/api/auth/refresh')
        .set('Cookie', userCookies)
        .set(csrfHeaders(passwordUser.csrfToken))
        .expect(401);
      expect(reuse.body.code).toBe('TOKEN_REVOKED');

      const rotatedAfterReuse = await request(server)
        .post('/api/auth/refresh')
        .set('Cookie', rotatedCookies)
        .set(csrfHeaders(passwordUser.csrfToken))
        .expect(401);
      expect(rotatedAfterReuse.body.code).toBe('TOKEN_REVOKED');
    } finally {
      await request(server)
        .delete(`/api/users/${userId}`)
        .set('Cookie', adminCookies)
        .set(csrfHeaders(admin.csrfToken))
        .expect(204);
    }
  });

  it('rate limits refresh requests per session family', async () => {
    const user = await loginUser('superadmin', ADMIN_PASSWORD);
    let userCookies = cookieHeader(
      user.csrfCookie,
      user.accessCookie,
      user.refreshCookie,
    );

    for (let attempt = 0; attempt < 30; attempt += 1) {
      const response = await request(server)
        .post('/api/auth/refresh')
        .set('Cookie', userCookies)
        .set(csrfHeaders(user.csrfToken))
        .expect(200);
      userCookies = cookieHeader(
        user.csrfCookie,
        cookiePair(response, 'access_token'),
        cookiePair(response, 'refresh_token'),
      );
    }

    const limited = await request(server)
      .post('/api/auth/refresh')
      .set('Cookie', userCookies)
      .set(csrfHeaders(user.csrfToken))
      .expect(429);
    expect(limited.headers['retry-after']).toBeDefined();
    expect(limited.body.code).toBe('RATE_LIMITED');
  }, 30_000);
});
