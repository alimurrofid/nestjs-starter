import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import type { AuditService } from '../audit/audit.service.js';
import type { PermissionService } from '../rbac/permission.service.js';
import { PermissionsService } from './permissions.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of [
    'from',
    'innerJoin',
    'where',
    'limit',
    'groupBy',
    'for',
    'values',
    'returning',
  ]) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

const actor = {
  id: 1,
  sessionId: 's1',
  username: 'superadmin',
  name: 'Super Admin',
};

describe('PermissionsService', () => {
  it('creates a permission without linking super-admin role and invalidates super-admins', async () => {
    const createdRow = {
      id: 42,
      code: 'reports.export',
      name: 'Export Reports',
      groupName: 'reports',
      description: null,
      isActive: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      createdBy: 1,
      updatedBy: 1,
    };
    const insert = vi.fn(() => chain([createdRow]));
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));
    const permissionService = {
      invalidateSuperAdmins: vi.fn().mockResolvedValue(undefined),
    } as unknown as PermissionService;
    const audit = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditService;

    const service = new PermissionsService(
      { db: { insert, select } } as unknown as DatabaseService,
      audit,
      permissionService,
    );

    const result = await service.create(
      { code: 'reports.export', name: 'Export Reports', group_name: 'reports' },
      actor,
    );

    expect(insert).toHaveBeenCalledTimes(1);
    expect(permissionService.invalidateSuperAdmins).toHaveBeenCalledTimes(1);
    expect(result.group_name).toBe('reports');
  });

  it('locks and deletes an unused permission inside a transaction', async () => {
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce(chain([{ id: 42 }]))
        .mockReturnValueOnce(chain([]))
        .mockReturnValueOnce(chain([]))
        .mockReturnValueOnce(chain([{ count: 0 }])),
      delete: vi.fn(() => chain([{ id: 42, code: 'reports.export' }])),
    };
    const permissionService = {
      invalidateSuperAdmins: vi.fn().mockResolvedValue(undefined),
    } as unknown as PermissionService;
    const audit = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditService;

    const service = new PermissionsService(
      {
        db: {
          transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
        },
      } as unknown as DatabaseService,
      audit,
      permissionService,
    );

    await service.remove(42, actor);

    expect(tx.delete).toHaveBeenCalledTimes(1);
    expect(permissionService.invalidateSuperAdmins).toHaveBeenCalledTimes(1);
  });

  it('rejects permission delete with 409 when used by non-super-admin role', async () => {
    const tx = {
      select: vi
        .fn()
        .mockReturnValueOnce(chain([{ id: 42 }]))
        .mockReturnValueOnce(chain([{ permissionId: 42 }]))
        .mockReturnValueOnce(chain([]))
        .mockReturnValueOnce(chain([{ count: 0 }])),
      delete: vi.fn(),
    };

    const service = new PermissionsService(
      {
        db: {
          transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
        },
      } as unknown as DatabaseService,
      { record: vi.fn() } as unknown as AuditService,
      { invalidateSuperAdmins: vi.fn() } as unknown as PermissionService,
    );

    await expect(service.remove(42, actor)).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
    });
    expect(tx.delete).not.toHaveBeenCalled();
  });
});
