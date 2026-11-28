import { z } from 'zod';
import type { UserRow } from '../../database/schema/index.js';
import type { MenuNode } from '../../modules/menus/menus.mapper.js';
import { isoDatetime } from '../zod/zod.helpers.js';

export type PublicUserRow = Pick<
  UserRow,
  | 'id'
  | 'name'
  | 'username'
  | 'email'
  | 'phone'
  | 'address'
  | 'isActive'
  | 'lastLoginAt'
  | 'createdAt'
  | 'updatedAt'
>;

export const RoleBriefSchema = z
  .object({
    m_roles_id: z.number().int().meta({ example: 1 }),
    code: z.string().meta({ example: 'super-admin' }),
    name: z.string().meta({ example: 'Super Admin' }),
  })
  .meta({ id: 'RoleBrief' });

export const PermissionBriefSchema = z
  .object({
    m_permissions_id: z.number().int().meta({ example: 1 }),
    code: z.string().meta({ example: 'dashboard.view' }),
    name: z.string().meta({ example: 'Melihat dashboard' }),
  })
  .meta({ id: 'PermissionBrief' });

export const UserSchema = z
  .object({
    m_users_id: z.number().int().meta({ example: 1 }),
    name: z.string().meta({ example: 'Super Admin' }),
    username: z.string().meta({ example: 'superadmin' }),
    email: z.string().nullable().meta({ example: 'superadmin@example.com' }),
    phone: z.string().nullable().meta({ example: null }),
    address: z.string().nullable().meta({ example: null }),
    is_active: z.boolean().meta({ example: true }),
    last_login_at: isoDatetime()
      .nullable()
      .meta({ example: '2026-01-01T00:00:00.000Z' }),
    created_at: isoDatetime().meta({ example: '2026-01-01T00:00:00.000Z' }),
    updated_at: isoDatetime().nullable().meta({ example: null }),
  })
  .meta({ id: 'User' });

export const UserDetailSchema = UserSchema.extend({
  roles: z.array(RoleBriefSchema),
  direct_permissions: z.array(PermissionBriefSchema),
  effective_permissions: z
    .array(z.string())
    .meta({ example: ['dashboard.view', 'products.view'] }),
}).meta({ id: 'UserDetail' });

export type RoleBrief = z.infer<typeof RoleBriefSchema>;
export type PermissionBrief = z.infer<typeof PermissionBriefSchema>;
export type UserResponse = z.infer<typeof UserSchema>;
export type UserDetail = z.infer<typeof UserDetailSchema>;

export interface AuthContext {
  user: UserResponse;
  permissions: string[];
  menus: MenuNode[];
}

export function toUserResponse(row: PublicUserRow): UserResponse {
  return {
    m_users_id: row.id,
    name: row.name,
    username: row.username,
    email: row.email,
    phone: row.phone,
    address: row.address,
    is_active: row.isActive,
    last_login_at: row.lastLoginAt?.toISOString() ?? null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt?.toISOString() ?? null,
  };
}

export function toUserDetail(
  row: PublicUserRow,
  roles: RoleBrief[],
  directPermissions: PermissionBrief[],
  effectivePermissions: string[],
): UserDetail {
  return {
    ...toUserResponse(row),
    roles,
    direct_permissions: directPermissions,
    effective_permissions: effectivePermissions,
  };
}
