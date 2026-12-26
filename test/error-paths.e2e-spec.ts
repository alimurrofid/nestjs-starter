import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app-setup.js';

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

describe('API error paths (e2e)', () => {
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

  it('returns 400 VALIDATION_ERROR with a safe message for malformed JSON', async () => {
    const response = await request(server)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"username":')
      .expect(400);
    expect(response.body).toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Invalid request format.',
    });
    expect(response.body.request_id).toBeTruthy();
  });

  it('returns 415 for unsupported JSON charsets without falling into 500', async () => {
    const response = await request(server)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json; charset=iso-8859-1')
      .send('{}')
      .expect(415);
    expect(response.body.success).toBe(false);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(response.body.request_id).toBeTruthy();
  });

  it('returns 413 PAYLOAD_TOO_LARGE for request bodies larger than 1 MB', async () => {
    const response = await request(server)
      .post('/api/auth/login')
      .send({
        username: 'oversized',
        password: 'a'.repeat(1_100_000),
      })
      .expect(413);
    expect(response.body).toMatchObject({
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload is too large.',
    });
    expect(response.body.request_id).toBeTruthy();
  });

  it('documents unsupported-method (404) and unsupported-Accept (200 JSON) behavior', async () => {
    const unsupportedMethod = await request(server)
      .put('/api/health')
      .send({})
      .expect(404);
    expect(unsupportedMethod.body).toMatchObject({
      success: false,
      code: 'NOT_FOUND',
    });

    const unsupportedAccept = await request(server)
      .get('/api/health')
      .set('Accept', 'application/xml')
      .expect(200);
    expect(unsupportedAccept.headers['content-type']).toContain(
      'application/json',
    );
    expect(unsupportedAccept.body.data.status).toBe('ok');
  });

  it('rejects CSRF-invalid mutation variants with 403 CSRF_INVALID', async () => {
    const csrf = await request(server).get('/api/auth/csrf').expect(200);
    const csrfCookie = cookiePair(csrf, 'csrf_token');
    const csrfToken = csrf.body.data.token as string;
    expect(csrfCookie).toBeTruthy();

    const variants: {
      cookie: string;
      headers: Record<string, string>;
    }[] = [
      {
        cookie: csrfCookie!,
        headers: { 'X-CSRF-Token': csrfToken },
      },
      {
        cookie: csrfCookie!,
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      },
      {
        cookie: csrfCookie!,
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          'X-CSRF-Token': `${csrfToken}-mismatch`,
        },
      },
      {
        cookie: 'csrf_token=invalid.token.value',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          'X-CSRF-Token': 'invalid.token.value',
        },
      },
    ];

    for (const variant of variants) {
      const response = await request(server)
        .post('/api/auth/login')
        .set('Cookie', variant.cookie)
        .set(variant.headers)
        .send({ username: 'superadmin', password: 'password' });
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({
        success: false,
        code: 'CSRF_INVALID',
        message: 'CSRF token is missing or invalid.',
      });
    }
  });
});
