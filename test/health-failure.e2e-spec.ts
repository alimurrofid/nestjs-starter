import { Test, type TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app-setup.js';
import { DatabaseService } from './../src/database/database.service.js';

describe('Health endpoint failure (e2e)', () => {
  it('returns 503 SERVICE_UNAVAILABLE when the database ping fails', async () => {
    const ping = vi.fn().mockRejectedValue(new Error('database unavailable'));
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue({ ping })
      .compile();

    const app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    try {
      const response = await request(app.getHttpServer())
        .get('/api/health')
        .expect(503);
      expect(response.body).toMatchObject({
        success: false,
        message: 'Database is unavailable.',
        code: 'SERVICE_UNAVAILABLE',
      });
      expect(response.body.request_id).toBeTruthy();
      expect(response.body.timestamp).toBeTruthy();
      expect(ping).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });
});
