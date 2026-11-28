import { describe, expect, it } from 'vitest';
import { toUserResponse } from './user.mapper.js';
import type { UserRow } from '../../database/schema/index.js';

function user(overrides: Partial<UserRow> = {}): UserRow {
  return {
    id: 1,
    name: 'Admin',
    username: 'admin',
    email: 'admin@example.com',
    phone: null,
    address: null,
    passwordHash: 'secret',
    isActive: true,
    lastLoginAt: new Date('2026-01-02T03:04:05.000Z'),
    passwordChangedAt: null,
    failedLoginAttempts: 0,
    lockedUntil: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    createdBy: null,
    updatedBy: null,
    ...overrides,
  };
}

describe('toUserResponse', () => {
  it('maps to snake_case and ISO dates without leaking hashes', () => {
    const result = toUserResponse(user());

    expect(result).toEqual({
      m_users_id: 1,
      name: 'Admin',
      username: 'admin',
      email: 'admin@example.com',
      phone: null,
      address: null,
      is_active: true,
      last_login_at: '2026-01-02T03:04:05.000Z',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    expect(result).not.toHaveProperty('passwordHash');
    expect(toUserResponse(user({ updatedAt: null })).updated_at).toBeNull();
  });
});
