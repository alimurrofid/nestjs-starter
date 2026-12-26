import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';

function serviceWith(ping: ReturnType<typeof vi.fn>): HealthService {
  return new HealthService({ ping } as unknown as DatabaseService);
}

describe('HealthService', () => {
  it('returns ok when the database is reachable', async () => {
    const ping = vi.fn().mockResolvedValue(undefined);
    const service = serviceWith(ping);

    await expect(service.check()).resolves.toEqual({ status: 'ok' });
    expect(ping).toHaveBeenCalledTimes(1);
  });

  it('throws 503 SERVICE_UNAVAILABLE when the database ping fails', async () => {
    const ping = vi.fn().mockRejectedValue(new Error('connection refused'));
    const service = serviceWith(ping);

    try {
      await service.check();
      throw new Error('Expected ServiceUnavailableException');
    } catch (error) {
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      const exception = error as ServiceUnavailableException;
      expect(exception.getStatus()).toBe(503);
      expect(exception.getResponse()).toEqual({
        success: false,
        message: 'Database is unavailable.',
        code: 'SERVICE_UNAVAILABLE',
      });
    }
  });
});

describe('HealthController', () => {
  it('delegates the check to HealthService', async () => {
    const check = vi.fn().mockResolvedValue({ status: 'ok' });
    const controller = new HealthController({
      check,
    } as unknown as HealthService);

    await expect(controller.check()).resolves.toEqual({ status: 'ok' });
    expect(check).toHaveBeenCalledTimes(1);
  });
});
