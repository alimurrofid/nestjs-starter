import { describe, expect, it } from 'vitest';
import { toUserAccessResponse } from './access.mapper.js';

describe('toUserAccessResponse', () => {
  it('returns only the expected access response fields', () => {
    const result = toUserAccessResponse({
      id: 2,
      name: 'Admin',
      username: 'admin',
      email: 'admin@example.com',
      isActive: true,
      roles: [{ m_roles_id: 2, code: 'admin', name: 'Admin' }],
      directPermissionIds: [5],
      effectivePermissions: ['dashboard.view'],
    });

    expect(result).toEqual({
      m_users_id: 2,
      name: 'Admin',
      username: 'admin',
      email: 'admin@example.com',
      is_active: true,
      roles: [{ m_roles_id: 2, code: 'admin', name: 'Admin' }],
      direct_permission_ids: [5],
      effective_permissions: ['dashboard.view'],
    });
    expect(result).not.toHaveProperty('phone');
    expect(result).not.toHaveProperty('created_at');
  });
});
