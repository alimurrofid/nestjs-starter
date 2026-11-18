import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app-setup.js';

const RUN = Date.now().toString(36);
const ADMIN_PASSWORD = 'ChangeMe!12345';

function cookiePair(response: request.Response, name: string): string | undefined {
  const cookies = response.headers['set-cookie'] as unknown as string[] | undefined;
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

describe('Auth lifecycle (e2e)', () => {
  let app: INestApplication;
  let server: Server;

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
    const csrfRes = await request(server).get('/api/v1/auth/csrf').expect(200);
    const csrfCookie = cookiePair(csrfRes, 'csrf_token');
    const csrfToken = csrfRes.body.data.token as string;
    expect(csrfCookie).toBeTruthy();

    const loginRes = await request(server)
      .post('/api/v1/auth/login')
      .set('Cookie', csrfCookie!)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', csrfToken)
      .send({ username: 'superadmin', password: ADMIN_PASSWORD })
      .expect(200);

    const accessCookie = cookiePair(loginRes, 'access_token');
    const refreshCookie = cookiePair(loginRes, 'refresh_token');
    expect(accessCookie).toBeTruthy();
    expect(refreshCookie).toBeTruthy();

    const sessionCookies = cookieHeader(csrfCookie, accessCookie, refreshCookie);

    const me = await request(server)
      .get('/api/v1/auth/me')
      .set('Cookie', sessionCookies)
      .expect(200);
    expect(me.body.data.user.username).toBe('superadmin');

    const refreshRes = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', sessionCookies)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', csrfToken)
      .expect(200);

    const newAccessCookie = cookiePair(refreshRes, 'access_token');
    const newRefreshCookie = cookiePair(refreshRes, 'refresh_token');
    expect(newRefreshCookie).toBeTruthy();
    expect(newRefreshCookie).not.toBe(refreshCookie);

    const rotatedCookies = cookieHeader(csrfCookie, newAccessCookie, newRefreshCookie);
    const meAfter = await request(server)
      .get('/api/v1/auth/me')
      .set('Cookie', rotatedCookies)
      .expect(200);
    expect(meAfter.body.data.user.username).toBe('superadmin');

    // Reuse the OLD refresh token: must be rejected and revoke the family.
    const reuse = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', sessionCookies)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', csrfToken)
      .expect(401);
    expect(reuse.body.success).toBe(false);

    await request(server)
      .get('/api/v1/auth/me')
      .set('Cookie', rotatedCookies)
      .expect(401);
  });

  it('rate limits login attempts per username', async () => {
    const csrfRes = await request(server).get('/api/v1/auth/csrf').expect(200);
    const csrfCookie = cookiePair(csrfRes, 'csrf_token');
    const csrfToken = csrfRes.body.data.token as string;

    const username = `ratelimit-${RUN}`;
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 7; attempt += 1) {
      const res = await request(server)
        .post('/api/v1/auth/login')
        .set('Cookie', csrfCookie!)
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('X-CSRF-Token', csrfToken)
        .send({ username, password: 'WrongPassword123!' });
      statuses.push(res.status);
    }

    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
    expect(statuses[6]).toBe(429);
  });
});
