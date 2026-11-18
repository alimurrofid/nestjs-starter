import type { UserRow } from '../../database/schema/index.js';
import type { MenuNode } from '../../modules/rbac/menu.service.js';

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

export function toUserResponse(row: UserRow): UserResponse {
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
