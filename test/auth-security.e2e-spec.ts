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
    if (pair?.startsWith(`${name}=`)) {
      return pair;
    }
  }
  return undefined;
}

function cookieHeader(...pairs: (string | undefined)[]): string {
  return pairs.filter((pair): pair is string => Boolean(pair)).join('; ');
}

function setCookies(response: request.Response): string[] {
  return (
    (response.headers['set-cookie'] as unknown as string[] | undefined) ?? []
  );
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

interface SessionLogin {
  csrfCookie?: string;
  csrfToken: string;
  accessCookie?: string;
  refreshCookie?: string;
}

describe('Auth security edge cases (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let admin: SessionLogin;

  async function fetchCsrf(): Promise<{ cookie: string; token: string }> {
    const response = await request(server).get('/api/auth/csrf').expect(200);
    const cookie = cookiePair(response, 'csrf_token');
    expect(cookie).toBeTruthy();
    return { cookie: cookie!, token: response.body.data.token as string };
  }

  async function loginUser(
    username: string,
    password: string,
    expectedStatus = 200,
  ): Promise<{ response: request.Response; session: SessionLogin }> {
    const csrf = await fetchCsrf();
    const response = await request(server)
      .post('/api/auth/login')
      .set('Cookie', csrf.cookie)
      .set(csrfHeaders(csrf.token))
      .send({ username, password })
      .expect(expectedStatus);
    return {
      response,
      session: {
        csrfCookie: cookiePair(response, 'csrf_token') ?? csrf.cookie,
        csrfToken: csrfTokenFrom(response) ?? csrf.token,
        accessCookie: cookiePair(response, 'access_token'),
        refreshCookie: cookiePair(response, 'refresh_token'),
      },
    };
  }

  function sessionCookieHeader(session: SessionLogin): string {
    return cookieHeader(
      session.csrfCookie,
      session.accessCookie,
      session.refreshCookie,
    );
  }

  async function createUser(input: {
    username: string;
    password: string;
    isActive?: boolean;
  }): Promise<number> {
    const response = await request(server)
      .post('/api/users')
      .set('Cookie', sessionCookieHeader(admin))
      .set(csrfHeaders(admin.csrfToken))
      .send({
        name: `Security ${input.username}`,
        username: input.username,
        password: input.password,
        is_active: input.isActive,
      })
      .expect(201);
    return response.body.data.m_users_id as number;
  }

  async function deleteUser(userId: number): Promise<void> {
    await request(server)
      .delete(`/api/users/${userId}`)
      .set('Cookie', sessionCookieHeader(admin))
      .set(csrfHeaders(admin.csrfToken))
      .expect(204);
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
    admin = (await loginUser('superadmin', ADMIN_PASSWORD)).session;
  });

  afterAll(async () => {
    await app.close();
  });

  it('logout-all revokes every session for the user, clears auth cookies, and rejects refresh reuse', async () => {
    const username = `logoutall_${RUN}`;
    const password = 'LogoutAll123!';
    const userId = await createUser({ username, password });
    try {
      const sessionOne = (await loginUser(username, password)).session;
      const sessionTwo = (await loginUser(username, password)).session;

      const logoutAll = await request(server)
        .post('/api/auth/logout-all')
        .set('Cookie', sessionCookieHeader(sessionOne))
        .set(csrfHeaders(sessionOne.csrfToken))
        .expect(204);
      expect(logoutAll.text).toBe('');
      const cleared = setCookies(logoutAll).join('; ');
      expect(cleared).toContain('access_token=;');
      expect(cleared).toContain('refresh_token=;');
      expect(cleared).toContain('csrf_token=;');

      await request(server)
        .get('/api/auth/me')
        .set('Cookie', sessionCookieHeader(sessionOne))
        .expect(401);
      await request(server)
        .get('/api/auth/me')
        .set('Cookie', sessionCookieHeader(sessionTwo))
        .expect(401);

      const refresh = await request(server)
        .post('/api/auth/refresh')
        .set('Cookie', sessionCookieHeader(sessionTwo))
        .set(csrfHeaders(sessionTwo.csrfToken))
        .expect(401);
      expect(refresh.body.code).toBe('TOKEN_REVOKED');
    } finally {
      await deleteUser(userId);
    }
  });

  it('rejects invalid change-password inputs and rotates the session on success', async () => {
    const username = `chpwd_${RUN}`;
    const initialPassword = 'InitialPass123!';
    const newPassword = 'NewPassword123!';
    const userId = await createUser({ username, password: initialPassword });
    try {
      const session = (await loginUser(username, initialPassword)).session;
      const cookies = sessionCookieHeader(session);
      const requestWith = (body: Record<string, unknown>) =>
        request(server)
          .put('/api/auth/password')
          .set('Cookie', cookies)
          .set(csrfHeaders(session.csrfToken))
          .send(body);

      const mismatch = await requestWith({
        current_password: initialPassword,
        password: newPassword,
        password_confirmation: 'DifferentPassword123!',
      }).expect(422);
      expect(mismatch.body.code).toBe('VALIDATION_ERROR');
      expect(mismatch.body.errors).toHaveProperty('password_confirmation');

      const tooShort = await requestWith({
        current_password: initialPassword,
        password: 'short',
        password_confirmation: 'short',
      }).expect(422);
      expect(tooShort.body.errors).toHaveProperty('password');

      const wrongCurrent = await requestWith({
        current_password: 'WrongPassword123!',
        password: newPassword,
        password_confirmation: newPassword,
      }).expect(422);
      expect(wrongCurrent.body.errors).toHaveProperty('current_password');

      const changed = await requestWith({
        current_password: initialPassword,
        password: newPassword,
        password_confirmation: newPassword,
      }).expect(204);
      expect(changed.text).toBe('');
      const rotatedAccess = cookiePair(changed, 'access_token');
      const rotatedRefresh = cookiePair(changed, 'refresh_token');
      expect(rotatedRefresh).toBeTruthy();
      expect(rotatedRefresh).not.toBe(session.refreshCookie);

      const rotatedCookies = cookieHeader(
        session.csrfCookie,
        rotatedAccess,
        rotatedRefresh,
      );
      await request(server)
        .get('/api/auth/me')
        .set('Cookie', rotatedCookies)
        .expect(200);

      // Reusing the old refresh token is detected as reuse and revoked.
      const reuse = await request(server)
        .post('/api/auth/refresh')
        .set('Cookie', cookies)
        .set(csrfHeaders(session.csrfToken))
        .expect(401);
      expect(reuse.body.code).toBe('TOKEN_REVOKED');
    } finally {
      await deleteUser(userId);
    }
  });

  it('prevents inactive users from logging in and revokes sessions when a user is deactivated', async () => {
    const inactiveUsername = `inactive_${RUN}`;
    const inactiveUserId = await createUser({
      username: inactiveUsername,
      password: 'InactivePass123!',
      isActive: false,
    });
    try {
      const { response } = await loginUser(
        inactiveUsername,
        'InactivePass123!',
        403,
      );
      expect(response.body.code).toBe('FORBIDDEN');
      expect(response.body.message).toContain('inactive');
      expect(cookiePair(response, 'access_token')).toBeUndefined();
      expect(cookiePair(response, 'refresh_token')).toBeUndefined();
    } finally {
      await deleteUser(inactiveUserId);
    }

    const activeUsername = `deactivated_${RUN}`;
    const activePassword = 'ActivePass123!';
    const activeUserId = await createUser({
      username: activeUsername,
      password: activePassword,
    });
    try {
      const session = (await loginUser(activeUsername, activePassword)).session;
      const cookies = sessionCookieHeader(session);
      await request(server)
        .get('/api/auth/me')
        .set('Cookie', cookies)
        .expect(200);

      await request(server)
        .patch(`/api/users/${activeUserId}`)
        .set('Cookie', sessionCookieHeader(admin))
        .set(csrfHeaders(admin.csrfToken))
        .send({ is_active: false })
        .expect(200);

      const me = await request(server)
        .get('/api/auth/me')
        .set('Cookie', cookies)
        .expect(401);
      expect(me.body.code).toBe('TOKEN_REVOKED');
      await request(server)
        .post('/api/auth/refresh')
        .set('Cookie', cookies)
        .set(csrfHeaders(session.csrfToken))
        .expect(401);
    } finally {
      await deleteUser(activeUserId);
    }
  });
});
