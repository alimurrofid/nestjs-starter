import type { PermissionRow } from '../../database/schema/index.js';

export interface PermissionResponse {
  m_permissions_id: number;
  code: string;
  name: string;
  group_name: string | null;
  description: string | null;
  is_active: boolean;
  roles_count: number;
  users_count: number;
  created_at: string;
  updated_at: string | null;
}

export function toPermissionResponse(
  row: PermissionRow,
  counts: { roles: number; users: number } = { roles: 0, users: 0 },
): PermissionResponse {
  return {
    m_permissions_id: row.id,
    code: row.code,
    name: row.name,
    group_name: row.groupName,
    description: row.description,
    is_active: row.isActive,
    roles_count: counts.roles,
    users_count: counts.users,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt?.toISOString() ?? null,
  };
}
