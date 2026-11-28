import type { UserRow } from '../../database/schema/index.js';
import type { MenuNode } from '../../modules/menus/menus.mapper.js';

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

export interface UserResponse {
  id: number;
  name: string;
  username: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RoleBrief {
  id: number;
  code: string;
  name: string;
}

export interface PermissionBrief {
  id: number;
  code: string;
  name: string;
}

export interface UserDetail extends UserResponse {
  roles: RoleBrief[];
  direct_permissions: PermissionBrief[];
  effective_permissions: string[];
}

export interface AuthContext {
  user: UserResponse;
  permissions: string[];
  menus: MenuNode[];
}

export function toUserResponse(row: PublicUserRow): UserResponse {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    email: row.email,
    phone: row.phone,
    address: row.address,
    is_active: row.isActive,
    last_login_at: row.lastLoginAt?.toISOString() ?? null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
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
