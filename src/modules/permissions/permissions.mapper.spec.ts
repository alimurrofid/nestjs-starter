import { describe, expect, it } from 'vitest';
import type { PermissionRow } from '../../database/schema/index.js';
import {
  PermissionSchema,
  toPermissionResponse,
} from './permissions.mapper.js';

function row(overrides: Partial<PermissionRow> = {}): PermissionRow {
  return {
    id: 10,
    code: 'dashboard.view',
    name: 'View dashboard',
    groupName: 'dashboard',
    description: 'Access the dashboard page',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: null,
    createdBy: 1,
    updatedBy: 1,
    ...overrides,
  };
}

describe('toPermissionResponse', () => {
  it('maps permission fields with role/user counts', () => {
    const response = toPermissionResponse(row(), { roles: 2, users: 5 });
    expect(response).toEqual({
      m_permissions_id: 10,
      code: 'dashboard.view',
      name: 'View dashboard',
      group_name: 'dashboard',
      description: 'Access the dashboard page',
      is_active: true,
      roles_count: 2,
      users_count: 5,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: null,
    });
    expect(PermissionSchema.parse(response)).toEqual(response);
  });

  it('defaults counts to zero and supports null description with updatedAt', () => {
    const response = toPermissionResponse(
      row({
        description: null,
        updatedAt: new Date('2026-02-01T00:00:00.000Z'),
      }),
    );
    expect(response.roles_count).toBe(0);
    expect(response.users_count).toBe(0);
    expect(response.description).toBeNull();
    expect(response.updated_at).toBe('2026-02-01T00:00:00.000Z');
  });
});
