import { describe, expect, it } from 'vitest';
import type { UserRow } from '../../database/schema/index.js';
import type { MenuNode } from '../menus/menus.mapper.js';
import {
  CsrfTokenSchema,
  toAuthContext,
  toUserResponse,
} from './auth.mapper.js';

function user(overrides: Partial<UserRow> = {}): UserRow {
  return {
    id: 1,
    name: 'User',
    username: 'user',
    email: 'user@example.com',
    phone: null,
    address: null,
    passwordHash: 'hash',
    isActive: true,
    lastLoginAt: new Date('2026-01-02T00:00:00.000Z'),
    passwordChangedAt: null,
    failedLoginAttempts: 0,
    lockedUntil: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
    ...overrides,
  };
}

describe('auth mapper', () => {
  it('builds auth context with mapped user, permissions, and menus', () => {
    const menus: MenuNode[] = [
      {
        m_menus_id: 1,
        code: 'dashboard',
        name: 'Dashboard',
        url: '/dashboard',
        icon: null,
        parent_id: null,
        sort_order: 1,
        permission_id: 1,
        permission_code: 'dashboard.view',
        is_active: true,
        children: [],
      },
    ];
    const context = toAuthContext(user(), ['dashboard.view'], menus);
    expect(context.user).toEqual(toUserResponse(user()));
    expect(context.permissions).toEqual(['dashboard.view']);
    expect(context.menus).toEqual(menus);
  });

  it('maps user response without exposing password or audit fields', () => {
    const response = toUserResponse(user({ updatedAt: null }));
    expect(response).toEqual({
      m_users_id: 1,
      name: 'User',
      username: 'user',
      email: 'user@example.com',
      phone: null,
      address: null,
      is_active: true,
      last_login_at: '2026-01-02T00:00:00.000Z',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: null,
    });
    expect(response).not.toHaveProperty('password_hash');
    expect(response).not.toHaveProperty('passwordHash');
  });

  it('validates the CSRF token response schema', () => {
    expect(
      CsrfTokenSchema.parse({
        token: 'token',
        expires_at: '2026-01-01T00:00:00.000Z',
      }),
    ).toEqual({ token: 'token', expires_at: '2026-01-01T00:00:00.000Z' });
  });
});
