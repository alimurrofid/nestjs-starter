import type { RoleRow } from '../../database/schema/index.js';

export interface RoleBriefResponse {
  m_roles_id: number;
  code: string;
  name: string;
}

export interface RolePermissionSummary {
  m_roles_id: number;
  code: string;
  name: string;
  is_active: boolean;
  is_super_admin: boolean;
  permission_ids: number[];
  permissions_count: number;
  users_count: number;
}

export interface RolePermissionDetail extends RolePermissionSummary {
  description: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface UserAccessResponse {
  m_users_id: number;
  name: string;
  username: string;
  email: string | null;
  is_active: boolean;
  roles: RoleBriefResponse[];
  direct_permission_ids: number[];
  effective_permissions: string[];
}

export function toRolePermissionSummary(
  role: Pick<RoleRow, 'id' | 'code' | 'name' | 'isActive' | 'isSuperAdmin'>,
  permissionIds: number[],
  usersCount: number,
): RolePermissionSummary {
  const sortedIds = [...permissionIds].sort((a, b) => a - b);
  return {
    m_roles_id: role.id,
    code: role.code,
    name: role.name,
    is_active: role.isActive,
    is_super_admin: role.isSuperAdmin,
    permission_ids: sortedIds,
    permissions_count: sortedIds.length,
    users_count: usersCount,
  };
}

export function toRolePermissionDetail(
  role: RoleRow,
  permissionIds: number[],
  usersCount: number,
): RolePermissionDetail {
  return {
    ...toRolePermissionSummary(role, permissionIds, usersCount),
    description: role.description,
    created_at: role.createdAt.toISOString(),
    updated_at: role.updatedAt?.toISOString() ?? null,
  };
}

export function toUserAccessResponse(input: {
  id: number;
  name: string;
  username: string;
  email: string | null;
  isActive: boolean;
  roles: RoleBriefResponse[];
  directPermissionIds: number[];
  effectivePermissions: string[];
}): UserAccessResponse {
  return {
    m_users_id: input.id,
    name: input.name,
    username: input.username,
    email: input.email,
    is_active: input.isActive,
    roles: input.roles,
    direct_permission_ids: [...input.directPermissionIds].sort((a, b) => a - b),
    effective_permissions: input.effectivePermissions,
  };
}
