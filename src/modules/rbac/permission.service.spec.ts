import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import { PermissionService } from './permission.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of ['from', 'innerJoin', 'where', 'limit', 'groupBy']) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

function serviceWith(
  select: ReturnType<typeof vi.fn>,
  execute: ReturnType<typeof vi.fn>,
) {
  return new PermissionService({
    db: { select, execute },
  } as unknown as DatabaseService);
}

describe('PermissionService', () => {
  it('loads non-super-admin permissions from the view and caches them', async () => {
    const select = vi.fn(() => chain([]));
    const execute = vi.fn().mockResolvedValue({
      rows: [
        { permission_id: 1, permission_code: 'dashboard.view' },
        { permission_id: 2, permission_code: 'products.view' },
      ],
    });
    const service = serviceWith(select, execute);

    const first = await service.getEffective(1);
    const second = await service.getEffective(1);

    expect(first).toEqual({
      permissions: ['dashboard.view', 'products.view'],
      permissionIds: [1, 2],
      isSuperAdmin: false,
    });
    expect(second).toEqual(first);
    expect(select).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(1);

    service.invalidate(1);
    await service.getEffective(1);
    expect(select).toHaveBeenCalledTimes(2);
  });

  it('gives super-admin all active permissions', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([{ id: 1 }]))
      .mockReturnValueOnce(
        chain([
          { id: 2, code: 'products.view' },
          { id: 1, code: 'dashboard.view' },
        ]),
      );
    const execute = vi.fn();
    const service = serviceWith(select, execute);

    const result = await service.getEffective(1);

    expect(result.isSuperAdmin).toBe(true);
    expect(result.permissions).toEqual(['dashboard.view', 'products.view']);
    expect(result.permissionIds).toEqual([2, 1]);
    expect(execute).not.toHaveBeenCalled();
  });

  it('answers hasAll hasAny and super-admin checks', async () => {
    const select = vi.fn().mockReturnValue(chain([{ id: 1, count: 2 }]));
    const execute = vi.fn().mockResolvedValue({
      rows: [{ permission_id: 1, permission_code: 'dashboard.view' }],
    });
    const service = serviceWith(select, execute);

    await expect(service.hasAll(1, ['dashboard.view'])).resolves.toBe(true);
    await expect(service.hasAny(1, ['nope', 'dashboard.view'])).resolves.toBe(
      true,
    );
    await expect(service.isSuperAdminUser(1)).resolves.toBe(true);
    await expect(service.countActiveSuperAdminUsers()).resolves.toBe(2);
  });

  it('returns false for missing permissions and non-super-admin checks', async () => {
    const select = vi.fn(() => chain([]));
    const execute = vi.fn().mockResolvedValue({
      rows: [{ permission_id: 1, permission_code: 'dashboard.view' }],
    });
    const service = serviceWith(select, execute);

    await expect(service.hasAll(1, ['missing.view'])).resolves.toBe(false);
    await expect(service.hasAny(1, ['missing.view'])).resolves.toBe(false);
    await expect(service.isSuperAdminUser(1)).resolves.toBe(false);
  });

  it('does not overwrite cache with stale data when invalidate runs mid-flight', async () => {
    let resolveQuery!: (value: { rows: unknown[] }) => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const select = vi.fn(() => chain([]));
    const execute = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<{ rows: unknown[] }>((resolve) => {
            resolveQuery = resolve;
            markStarted();
          }),
      )
      .mockResolvedValueOnce({
        rows: [{ permission_id: 2, permission_code: 'products.view' }],
      });
    const service = serviceWith(select, execute);

    const inflight = service.getEffective(42);
    await started;
    service.invalidate(42);
    resolveQuery({
      rows: [{ permission_id: 1, permission_code: 'dashboard.view' }],
    });
    const staleResult = await inflight;
    expect(staleResult.permissions).toEqual(['dashboard.view']);

    // Next call must miss cache because invalidate incremented the epoch mid-flight
    const fresh = await service.getEffective(42);
    expect(fresh.permissions).toEqual(['products.view']);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('invalidates users with a role', async () => {
    const select = vi.fn(() => chain([{ userId: 7 }]));
    const service = serviceWith(select, vi.fn());
    const invalidate = vi.spyOn(service, 'invalidate');

    await service.invalidateUsersWithRole(3);

    expect(invalidate).toHaveBeenCalledWith(7);
  });

  it('invalidates users with a permission through roles, direct grants, and super-admins', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([{ userId: 1 }]))
      .mockReturnValueOnce(chain([{ userId: 2 }]))
      .mockReturnValueOnce(chain([{ userId: 1 }, { userId: 3 }]));
    const service = serviceWith(select, vi.fn());
    const invalidate = vi.spyOn(service, 'invalidate');

    await service.invalidateUsersWithPermission(5);

    expect(invalidate).toHaveBeenCalledTimes(3);
    expect(invalidate).toHaveBeenCalledWith(1);
    expect(invalidate).toHaveBeenCalledWith(2);
    expect(invalidate).toHaveBeenCalledWith(3);
  });

  it('invalidates all super-admin users', async () => {
    const select = vi.fn().mockReturnValueOnce(chain([{ userId: 9 }]));
    const service = serviceWith(select, vi.fn());
    const invalidate = vi.spyOn(service, 'invalidate');

    await service.invalidateSuperAdmins();

    expect(invalidate).toHaveBeenCalledWith(9);
  });

  it('returns sorted permissions via getEffectivePermissions and bounds cache size', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      const select = vi.fn(() => chain([]));
      const execute = vi.fn().mockResolvedValue({
        rows: [{ permission_id: 1, permission_code: 'dashboard.view' }],
      });
      const service = serviceWith(select, execute);

      await expect(service.getEffectivePermissions(1)).resolves.toEqual([
        'dashboard.view',
      ]);
      await expect(service.hasAll(1, [])).resolves.toBe(true);
      await expect(service.hasAny(1, [])).resolves.toBe(true);

      // Populate cache up to limit, expire first batch, then trigger expired cleanup & LRU eviction
      for (let id = 2; id <= 2500; id++) {
        await service.getEffective(id);
      }
      vi.advanceTimersByTime(61_000);
      for (let id = 2501; id <= 7505; id++) {
        await service.getEffective(id);
      }

      // Expired user 1 and evicted oldest active entries must reload cleanly
      const callsBefore = select.mock.calls.length;
      await service.getEffective(1);
      expect(select.mock.calls.length).toBeGreaterThan(callsBefore);
    } finally {
      vi.useRealTimers();
    }
  });
});
