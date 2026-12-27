import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import {
  DashboardService,
  DashboardSummarySchema,
} from './dashboard.service.js';

function serviceReturning(execute: ReturnType<typeof vi.fn>): DashboardService {
  return new DashboardService({
    db: { execute },
  } as unknown as DatabaseService);
}

describe('DashboardService.summary', () => {
  it('maps aggregated counts into numeric summary values', async () => {
    const execute = vi.fn().mockResolvedValue({
      rows: [
        {
          products_total: '10',
          products_active: 7,
          users_total: 3,
          users_active: 2,
          roles_total: 4,
          roles_active: 3,
          permissions_total: 25,
          permissions_active: 20,
          menus_total: 8,
          menus_active: 6,
        },
      ],
    });
    const service = serviceReturning(execute);

    const summary = await service.summary();

    expect(summary).toEqual({
      products: { total: 10, active: 7 },
      users: { total: 3, active: 2 },
      roles: { total: 4, active: 3 },
      permissions: { total: 25, active: 20 },
      menus: { total: 8, active: 6 },
    });
    expect(DashboardSummarySchema.parse(summary)).toEqual(summary);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('defaults missing counts to zero', async () => {
    const execute = vi.fn().mockResolvedValue({ rows: [] });
    const service = serviceReturning(execute);

    await expect(service.summary()).resolves.toEqual({
      products: { total: 0, active: 0 },
      users: { total: 0, active: 0 },
      roles: { total: 0, active: 0 },
      permissions: { total: 0, active: 0 },
      menus: { total: 0, active: 0 },
    });
  });

  it('coerces null/undefined individual keys to zero', async () => {
    const execute = vi.fn().mockResolvedValue({
      rows: [
        {
          products_total: null,
          users_active: undefined,
          roles_active: null,
          permissions_active: undefined,
          menus_active: null,
        },
      ],
    });
    const service = serviceReturning(execute);

    const summary = await service.summary();

    expect(summary.products.total).toBe(0);
    expect(summary.products.active).toBe(0);
    expect(summary.users.active).toBe(0);
    expect(summary.roles.active).toBe(0);
    expect(summary.permissions.active).toBe(0);
    expect(summary.menus.active).toBe(0);
  });
});
