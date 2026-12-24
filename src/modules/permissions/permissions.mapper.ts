import { z } from 'zod';
import type { PermissionRow } from '../../database/schema/index.js';
import { isoDatetime } from '../../common/zod/zod.helpers.js';

export const PermissionSchema = z
  .object({
    m_permissions_id: z.number().int().meta({ example: 1 }),
    code: z.string().meta({ example: 'dashboard.view' }),
    name: z.string().meta({ example: 'View dashboard' }),
    group_name: z.string().meta({ example: 'dashboard' }),
    description: z
      .string()
      .nullable()
      .meta({ example: 'Access the dashboard page' }),
    is_active: z.boolean().meta({ example: true }),
    roles_count: z.number().int().meta({ example: 3 }),
    users_count: z.number().int().meta({ example: 0 }),
    created_at: isoDatetime().meta({ example: '2026-01-01T00:00:00.000Z' }),
    updated_at: isoDatetime().nullable().meta({ example: null }),
  })
  .meta({ id: 'Permission' });

export type PermissionResponse = z.infer<typeof PermissionSchema>;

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
