import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app-setup.js';

function csrfTokenFrom(response: request.Response): string | undefined {
  const cookies = response.headers['set-cookie'] as unknown as
    | string[]
    | undefined;
  const cookie = cookies?.find((value) => value.startsWith('csrf_token='));
  return cookie?.split(';')[0]?.slice('csrf_token='.length);
}

describe('API (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    agent = request.agent(app.getHttpServer());
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health', async () => {
    const response = await agent.get('/api/v1/health').expect(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.status).toBe('ok');
  });

  it('GET /api/v1/auth/csrf sets csrf cookie and returns token', async () => {
    const response = await agent.get('/api/v1/auth/csrf').expect(200);
    expect(response.body.data.token).toBeTruthy();
    const cookies = response.headers['set-cookie'] as unknown as string[];
    expect(cookies.join(';')).toContain('csrf_token=');
  });

  it('GET /api/v1/auth/me without token returns 401', async () => {
    const response = await agent.get('/api/v1/auth/me').expect(401);
    expect(response.body.code).toBe('UNAUTHENTICATED');
  });

  it('POST /api/v1/auth/login without CSRF returns 403', async () => {
    await agent.get('/api/v1/auth/csrf');
    const response = await agent
      .post('/api/v1/auth/login')
      .send({ username: 'superadmin', password: 'wrong-password' })
      .expect(403);
    expect(response.body.code).toBe('CSRF_INVALID');
  });

  it('full auth flow: csrf -> login -> me -> logout', async () => {
    const csrf = await agent.get('/api/v1/auth/csrf').expect(200);
    let token = csrf.body.data.token as string;

    const login = await agent
      .post('/api/v1/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', token)
      .send({ username: 'superadmin', password: 'password' })
      .expect(200);
    token = csrfTokenFrom(login) ?? token;

    expect(login.body.data.user.username).toBe('superadmin');
    expect(login.body.data.permissions).toContain('dashboard.view');
    expect(login.body.data.menus.length).toBeGreaterThan(0);

    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body.data.user.m_users_id).toBe(login.body.data.user.m_users_id);

    const logout = await agent
      .post('/api/v1/auth/logout')
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('X-CSRF-Token', token)
      .expect(204);
    expect(logout.text).toBe('');

    await agent.get('/api/v1/auth/me').expect(401);
  });
});
