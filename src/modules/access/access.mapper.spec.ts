import { describe, expect, it } from 'vitest';
import type { RoleRow } from '../../database/schema/index.js';
import {
  RolePermissionDetailSchema,
  RolePermissionSummarySchema,
  toRolePermissionDetail,
  toRolePermissionSummary,
  toUserAccessResponse,
  UserAccessSchema,
} from './access.mapper.js';

function roleRow(overrides: Partial<RoleRow> = {}): RoleRow {
  return {
    id: 2,
    code: 'admin',
    name: 'Admin',
    description: 'Operations administrator',
    isActive: true,
    isSuperAdmin: false,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    createdBy: 1,
    updatedBy: 1,
    ...overrides,
  };
}

describe('toUserAccessResponse', () => {
  it('returns only the expected access response fields and sorts direct permissions', () => {
    const result = toUserAccessResponse({
      id: 2,
      name: 'Admin',
      username: 'admin',
      email: 'admin@example.com',
      isActive: true,
      roles: [{ m_roles_id: 2, code: 'admin', name: 'Admin' }],
      directPermissionIds: [5, 1],
      effectivePermissions: ['dashboard.view'],
    });

    expect(result).toEqual({
      m_users_id: 2,
      name: 'Admin',
      username: 'admin',
      email: 'admin@example.com',
      is_active: true,
      roles: [{ m_roles_id: 2, code: 'admin', name: 'Admin' }],
      direct_permission_ids: [1, 5],
      effective_permissions: ['dashboard.view'],
    });
    expect(result).not.toHaveProperty('phone');
    expect(result).not.toHaveProperty('created_at');
    expect(UserAccessSchema.parse(result)).toEqual(result);
  });
});

describe('role permission mappers', () => {
  it('maps role permission summaries with sorted unique ids and counts', () => {
    const result = toRolePermissionSummary(roleRow(), [5, 1, 3], 4);
    expect(result).toEqual({
      m_roles_id: 2,
      code: 'admin',
      name: 'Admin',
      is_active: true,
      is_super_admin: false,
      permission_ids: [1, 3, 5],
      permissions_count: 3,
      users_count: 4,
    });
    expect(RolePermissionSummarySchema.parse(result)).toEqual(result);
  });

  it('maps role permission detail with nullable updated_at and ISO timestamps', () => {
    const detail = toRolePermissionDetail(
      roleRow({ updatedAt: null, description: null }),
      [2],
      1,
    );
    expect(detail).toMatchObject({
      description: null,
      updated_at: null,
      created_at: '2026-01-01T00:00:00.000Z',
    });
    expect(RolePermissionDetailSchema.parse(detail)).toEqual(detail);

    const withUpdated = toRolePermissionDetail(roleRow(), [], 0);
    expect(withUpdated.updated_at).toBe('2026-01-02T00:00:00.000Z');
  });
});
