export interface RoleBriefResponse {
  id: number;
  code: string;
  name: string;
}

export interface UserAccessResponse {
  id: number;
  name: string;
  username: string;
  email: string | null;
  is_active: boolean;
  roles: RoleBriefResponse[];
  direct_permission_ids: number[];
  effective_permissions: string[];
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
    id: input.id,
    name: input.name,
    username: input.username,
    email: input.email,
    is_active: input.isActive,
    roles: input.roles,
    direct_permission_ids: input.directPermissionIds,
    effective_permissions: input.effectivePermissions,
  };
}
