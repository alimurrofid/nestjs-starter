import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { PermissionService } from '../../modules/rbac/permission.service.js';
import {
  ANY_PERMISSIONS_KEY,
  PERMISSIONS_KEY,
} from '../decorators/permissions.decorator.js';
import { PermissionsGuard } from './permissions.guard.js';

function contextFor(user?: {
  id: number;
  sessionId: string;
  username: string;
  name: string;
}): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

function makeGuard(options: {
  requiredAll?: string[];
  requiredAny?: string[];
  effective?: {
    permissions: string[];
    permissionIds: number[];
    isSuperAdmin: boolean;
  };
}) {
  const reflector = {
    getAllAndOverride: vi.fn((key: string) => {
      if (key === PERMISSIONS_KEY) return options.requiredAll;
      if (key === ANY_PERMISSIONS_KEY) return options.requiredAny;
      return undefined;
    }),
  } as unknown as Reflector;
  const getEffective = vi.fn().mockResolvedValue(
    options.effective ?? {
      permissions: [],
      permissionIds: [],
      isSuperAdmin: false,
    },
  );
  const guard = new PermissionsGuard(reflector, {
    getEffective,
  } as unknown as PermissionService);
  return { guard, getEffective, reflector };
}

const user = {
  id: 1,
  sessionId: 'session-1',
  username: 'user',
  name: 'User',
};

describe('PermissionsGuard', () => {
  it('allows routes without permission metadata', async () => {
    const { guard, getEffective } = makeGuard({});
    await expect(guard.canActivate(contextFor(undefined))).resolves.toBe(true);
    expect(getEffective).not.toHaveBeenCalled();
  });

  it('requires authentication when permissions are declared', async () => {
    const { guard } = makeGuard({ requiredAll: ['dashboard.view'] });
    await expect(
      guard.canActivate(contextFor(undefined)),
    ).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });

  it('bypasses permission checks for super-admins', async () => {
    const { guard, getEffective } = makeGuard({
      requiredAll: ['anything.view'],
      effective: {
        permissions: [],
        permissionIds: [],
        isSuperAdmin: true,
      },
    });
    await expect(guard.canActivate(contextFor(user))).resolves.toBe(true);
    expect(getEffective).toHaveBeenCalledWith(1);
  });

  it('requires all-of permissions for RequirePermissions', async () => {
    const { guard } = makeGuard({
      requiredAll: ['dashboard.view', 'products.view'],
      effective: {
        permissions: ['dashboard.view'],
        permissionIds: [1],
        isSuperAdmin: false,
      },
    });
    await expect(guard.canActivate(contextFor(user))).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });

    const { guard: allowed } = makeGuard({
      requiredAll: ['dashboard.view', 'products.view'],
      effective: {
        permissions: ['products.view', 'dashboard.view'],
        permissionIds: [1, 2],
        isSuperAdmin: false,
      },
    });
    await expect(allowed.canActivate(contextFor(user))).resolves.toBe(true);
  });

  it('requires at least one permission for RequireAnyPermission', async () => {
    const { guard } = makeGuard({
      requiredAny: ['dashboard.view', 'settings.users.view'],
      effective: {
        permissions: ['dashboard.view'],
        permissionIds: [1],
        isSuperAdmin: false,
      },
    });
    await expect(guard.canActivate(contextFor(user))).resolves.toBe(true);

    const { guard: denied } = makeGuard({
      requiredAny: ['dashboard.view', 'settings.users.view'],
      effective: {
        permissions: [],
        permissionIds: [],
        isSuperAdmin: false,
      },
    });
    await expect(denied.canActivate(contextFor(user))).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });

  it('enforces both all-of and any-of when both metadata are present', async () => {
    const effective = {
      permissions: ['a', 'b', 'c'],
      permissionIds: [1, 2, 3],
      isSuperAdmin: false,
    };
    const passing = makeGuard({
      requiredAll: ['a', 'b'],
      requiredAny: ['c', 'd'],
      effective,
    });
    await expect(passing.guard.canActivate(contextFor(user))).resolves.toBe(
      true,
    );

    const failingAll = makeGuard({
      requiredAll: ['a', 'missing'],
      requiredAny: ['c'],
      effective,
    });
    await expect(
      failingAll.guard.canActivate(contextFor(user)),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    const failingAny = makeGuard({
      requiredAll: ['a'],
      requiredAny: ['missing'],
      effective,
    });
    await expect(
      failingAny.guard.canActivate(contextFor(user)),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('treats empty permission arrays as no requirement', async () => {
    const { guard, getEffective } = makeGuard({
      requiredAll: [],
      requiredAny: [],
    });
    await expect(guard.canActivate(contextFor(undefined))).resolves.toBe(true);
    expect(getEffective).not.toHaveBeenCalled();
  });
});
