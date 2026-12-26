import { describe, expect, it } from 'vitest';
import type { RoleRow } from '../../database/schema/index.js';
import {
  RoleDetailSchema,
  RoleSchema,
  toRoleResponse,
} from './roles.mapper.js';

function row(overrides: Partial<RoleRow> = {}): RoleRow {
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

describe('toRoleResponse', () => {
  it('maps role fields with counts and ISO timestamps', () => {
    const response = toRoleResponse(row(), { permissions: 4, users: 3 });
    expect(response).toEqual({
      m_roles_id: 2,
      code: 'admin',
      name: 'Admin',
      description: 'Operations administrator',
      is_active: true,
      is_super_admin: false,
      permissions_count: 4,
      users_count: 3,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-02T00:00:00.000Z',
    });
    expect(RoleSchema.parse(response)).toEqual(response);
    expect(
      RoleDetailSchema.parse({ ...response, permissions: [] }).permissions,
    ).toEqual([]);
  });

  it('defaults counts to zero and maps nullable updated_at', () => {
    const response = toRoleResponse(
      row({ description: null, updatedAt: null }),
    );
    expect(response.permissions_count).toBe(0);
    expect(response.users_count).toBe(0);
    expect(response.description).toBeNull();
    expect(response.updated_at).toBeNull();
  });
});
