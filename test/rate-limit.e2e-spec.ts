import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app-setup.js';

async function startServer(): Promise<{
  app: INestApplication;
  server: Server;
}> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleFixture.createNestApplication();
  configureApp(app);
  await app.init();
  return { app, server: app.getHttpServer() as Server };
}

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

describe('General rate limits (e2e)', () => {
  it('returns 429 with Retry-After for the general read limiter', async () => {
    const { app, server } = await startServer();
    try {
      let limitedAt = 0;
      let retryAfter: string | undefined;
      let limitedBody: { code?: string; message?: string } | undefined;
      for (let attempt = 1; attempt <= 305; attempt += 1) {
        const response = await request(server).get('/api/auth/csrf');
        if (response.status === 429) {
          limitedAt = attempt;
          retryAfter = response.headers['retry-after'] as string | undefined;
          limitedBody = response.body as { code?: string; message?: string };
          break;
        }
        expect(response.status, `attempt ${attempt}`).toBe(200);
      }
      expect(limitedAt).toBe(301);
      expect(retryAfter).toBeDefined();
      expect(limitedBody?.code).toBe('RATE_LIMITED');
      expect(limitedBody?.message).toBe(
        'Too many requests. Please try again later.',
      );
    } finally {
      await app.close();
    }
  }, 60_000);

  it('returns 429 with Retry-After for the general mutation limiter', async () => {
    const { app, server } = await startServer();
    try {
      const csrf = await request(server).get('/api/auth/csrf').expect(200);
      const csrfCookie = cookiePair(csrf, 'csrf_token');
      const csrfToken = csrf.body.data.token as string;
      expect(csrfCookie).toBeTruthy();

      let limitedAt = 0;
      let retryAfter: string | undefined;
      let limitedBody: { code?: string } | undefined;
      for (let attempt = 1; attempt <= 125; attempt += 1) {
        const response = await request(server)
          .post('/api/products')
          .set('Cookie', csrfCookie!)
          .set('X-Requested-With', 'XMLHttpRequest')
          .set('X-CSRF-Token', csrfToken)
          .send({});
        if (response.status === 429) {
          limitedAt = attempt;
          retryAfter = response.headers['retry-after'] as string | undefined;
          limitedBody = response.body as { code?: string };
          break;
        }
        expect(response.status, `attempt ${attempt}`).toBe(401);
      }
      expect(limitedAt).toBe(121);
      expect(retryAfter).toBeDefined();
      expect(limitedBody?.code).toBe('RATE_LIMITED');
    } finally {
      await app.close();
    }
  }, 60_000);
});
