import { z } from 'zod';
import type { RoleRow } from '../../database/schema/index.js';
import {
  RoleBriefSchema,
  type RoleBrief,
} from '../../common/mappers/user.mapper.js';
import { isoDatetime } from '../../common/zod/zod.helpers.js';

export type RoleBriefResponse = RoleBrief;

export const RolePermissionSummarySchema = z
  .object({
    m_roles_id: z.number().int().meta({ example: 2 }),
    code: z.string().meta({ example: 'admin' }),
    name: z.string().meta({ example: 'Admin' }),
    is_active: z.boolean().meta({ example: true }),
    is_super_admin: z.boolean().meta({ example: false }),
    permission_ids: z.array(z.number().int()).meta({ example: [1, 2] }),
    permissions_count: z.number().int().meta({ example: 2 }),
    users_count: z.number().int().meta({ example: 1 }),
  })
  .meta({ id: 'RolePermissionSummary' });

export const RolePermissionDetailSchema = RolePermissionSummarySchema.extend({
  description: z
    .string()
    .nullable()
    .meta({ example: 'Operations administrator' }),
  created_at: isoDatetime().meta({ example: '2026-01-01T00:00:00.000Z' }),
  updated_at: isoDatetime().nullable().meta({ example: null }),
}).meta({ id: 'RolePermissionDetail' });

export const UserAccessSchema = z
  .object({
    m_users_id: z.number().int().meta({ example: 2 }),
    name: z.string().meta({ example: 'Admin' }),
    username: z.string().meta({ example: 'admin' }),
    email: z.string().nullable().meta({ example: 'admin@example.com' }),
    is_active: z.boolean().meta({ example: true }),
    roles: z.array(RoleBriefSchema),
    direct_permission_ids: z.array(z.number().int()).meta({ example: [] }),
    effective_permissions: z
      .array(z.string())
      .meta({ example: ['dashboard.view'] }),
  })
  .meta({ id: 'UserAccess' });

export type RolePermissionSummary = z.infer<typeof RolePermissionSummarySchema>;
export type RolePermissionDetail = z.infer<typeof RolePermissionDetailSchema>;
export type UserAccessResponse = z.infer<typeof UserAccessSchema>;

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
