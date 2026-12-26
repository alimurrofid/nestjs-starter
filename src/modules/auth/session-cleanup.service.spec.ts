import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionService } from './session.service.js';
import { SessionCleanupService } from './session-cleanup.service.js';

const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;

describe('SessionCleanupService', () => {
  let deleteExpiredSessions: ReturnType<typeof vi.fn>;
  let service: SessionCleanupService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    deleteExpiredSessions = vi.fn().mockResolvedValue(0);
    service = new SessionCleanupService({
      deleteExpiredSessions,
    } as unknown as SessionService);
  });

  afterEach(() => {
    service.onApplicationShutdown();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('starts an unref interval on bootstrap and stops cleanup on shutdown', async () => {
    service.onApplicationBootstrap();
    expect(deleteExpiredSessions).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(CLEANUP_INTERVAL_MS);
    expect(deleteExpiredSessions).toHaveBeenCalledTimes(1);

    service.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(CLEANUP_INTERVAL_MS * 2);
    expect(deleteExpiredSessions).toHaveBeenCalledTimes(1);

    // Shutdown remains safe when called again without a running timer.
    service.onApplicationShutdown();
  });

  it('logs only when sessions were deleted', async () => {
    const log = vi.spyOn(Logger.prototype, 'log');
    deleteExpiredSessions.mockResolvedValueOnce(0);
    await service.run();
    expect(log).not.toHaveBeenCalled();

    deleteExpiredSessions.mockResolvedValueOnce(3);
    await service.run();
    expect(log).toHaveBeenCalledWith('Deleted 3 expired/revoked sessions.');
  });

  it('logs cleanup failures without throwing', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    deleteExpiredSessions.mockRejectedValueOnce(new Error('database down'));
    await expect(service.run()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      'Failed to clean up sessions: database down',
    );

    deleteExpiredSessions.mockRejectedValueOnce('raw failure');
    await expect(service.run()).resolves.toBeUndefined();
    expect(warn).toHaveBeenLastCalledWith(
      'Failed to clean up sessions: raw failure',
    );
  });
});
