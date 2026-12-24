import { z } from 'zod';
import type { RoleRow } from '../../database/schema/index.js';
import { PermissionBriefSchema } from '../../common/mappers/user.mapper.js';
import { isoDatetime } from '../../common/zod/zod.helpers.js';

export const RoleSchema = z
  .object({
    m_roles_id: z.number().int().meta({ example: 2 }),
    code: z.string().meta({ example: 'admin' }),
    name: z.string().meta({ example: 'Admin' }),
    description: z
      .string()
      .nullable()
      .meta({ example: 'Operations administrator' }),
    is_active: z.boolean().meta({ example: true }),
    is_super_admin: z.boolean().meta({ example: false }),
    permissions_count: z.number().int().meta({ example: 10 }),
    users_count: z.number().int().meta({ example: 1 }),
    created_at: isoDatetime().meta({ example: '2026-01-01T00:00:00.000Z' }),
    updated_at: isoDatetime().nullable().meta({ example: null }),
  })
  .meta({ id: 'Role' });

export const RoleDetailSchema = RoleSchema.extend({
  permissions: z.array(PermissionBriefSchema),
}).meta({ id: 'RoleDetail' });

export type RoleResponse = z.infer<typeof RoleSchema>;
export type RoleDetail = z.infer<typeof RoleDetailSchema>;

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
