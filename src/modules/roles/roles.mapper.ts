import type { RoleRow } from '../../database/schema/index.js';
import type { PermissionBrief } from '../../common/mappers/user.mapper.js';

export interface RoleResponse {
  m_roles_id: number;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
  is_super_admin: boolean;
  permissions_count: number;
  users_count: number;
  created_at: string;
  updated_at: string | null;
}

export interface RoleDetail extends RoleResponse {
  permissions: PermissionBrief[];
}

export function toRoleResponse(
  row: RoleRow,
  counts: { permissions: number; users: number } = { permissions: 0, users: 0 },
): RoleResponse {
  return {
    m_roles_id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    is_active: row.isActive,
    is_super_admin: row.isSuperAdmin,
    permissions_count: counts.permissions,
    users_count: counts.users,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt?.toISOString() ?? null,
  };
}
