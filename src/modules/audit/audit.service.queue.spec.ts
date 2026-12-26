import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../config/env.js';

const fsMocks = vi.hoisted(() => ({
  appendFile: vi.fn(),
  mkdir: vi.fn(),
  readdir: vi.fn(),
  unlink: vi.fn(),
}));

vi.mock('node:fs/promises', () => fsMocks);

import { AuditService } from './audit.service.js';

describe('AuditService queue and failure handling', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    env.AUDIT_LOG_DIR = 'storage/logs';
    env.AUDIT_LOG_RETENTION_DAYS = 14;
    env.APP_TIME_ZONE = 'UTC';
    fsMocks.mkdir.mockReset().mockResolvedValue(undefined);
    fsMocks.appendFile.mockReset().mockResolvedValue(undefined);
    fsMocks.readdir.mockReset().mockResolvedValue([]);
    fsMocks.unlink.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not start the next write until the prior write completes', async () => {
    let releaseFirst!: () => void;
    const firstWrite = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    fsMocks.appendFile
      .mockImplementationOnce(() => firstWrite)
      .mockResolvedValueOnce(undefined);
    const service = new AuditService();

    const first = service.record({ action: 'first', entityType: 'test' });
    const second = service.record({ action: 'second', entityType: 'test' });

    await vi.waitFor(() => {
      expect(fsMocks.appendFile).toHaveBeenCalledTimes(1);
    });
    expect(fsMocks.appendFile).toHaveBeenCalledTimes(1);

    releaseFirst();
    await Promise.all([first, second]);

    expect(fsMocks.appendFile).toHaveBeenCalledTimes(2);
    const firstLine = String(fsMocks.appendFile.mock.calls[0]?.[1]);
    const secondLine = String(fsMocks.appendFile.mock.calls[1]?.[1]);
    expect(JSON.parse(firstLine).action).toBe('first');
    expect(JSON.parse(secondLine).action).toBe('second');
  });

  it('logs and swallows write failures so business operations still succeed', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    fsMocks.appendFile
      .mockRejectedValueOnce(new Error('disk full'))
      .mockResolvedValueOnce(undefined);
    const service = new AuditService();

    await expect(
      service.record({ action: 'first', entityType: 'test' }),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      'Failed to write audit log: Error: disk full',
    );

    await expect(
      service.record({ action: 'second', entityType: 'test' }),
    ).resolves.toBeUndefined();
    expect(fsMocks.appendFile).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('swallows directory and cleanup errors while still writing the entry', async () => {
    const service = new AuditService();
    fsMocks.mkdir.mockRejectedValueOnce(new Error('mkdir denied'));
    await expect(
      service.record({ action: 'mkdir.failure', entityType: 'test' }),
    ).resolves.toBeUndefined();

    fsMocks.readdir.mockResolvedValueOnce(['audit-2020-01-01.log']);
    fsMocks.unlink.mockRejectedValueOnce(new Error('unlink denied'));
    fsMocks.appendFile.mockResolvedValueOnce(undefined);
    await expect(
      service.record({ action: 'unlink.failure', entityType: 'test' }),
    ).resolves.toBeUndefined();
  });

  it('waits for the pending write queue during application shutdown', async () => {
    let release!: () => void;
    fsMocks.appendFile.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const service = new AuditService();

    const recordPromise = service.record({
      action: 'pending',
      entityType: 'test',
    });
    await vi.waitFor(() => {
      expect(fsMocks.appendFile).toHaveBeenCalledTimes(1);
    });

    let shutdownResolved = false;
    const shutdownPromise = service.onApplicationShutdown().then(() => {
      shutdownResolved = true;
    });
    await Promise.resolve();
    expect(shutdownResolved).toBe(false);

    release();
    await shutdownPromise;
    expect(shutdownResolved).toBe(true);
    await recordPromise;
  });
});
