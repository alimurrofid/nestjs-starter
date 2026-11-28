import { z } from 'zod';
import type { UserRow } from '../../database/schema/index.js';
import {
  toUserResponse,
  UserSchema,
  type UserResponse,
} from '../../common/mappers/user.mapper.js';
import { isoDatetime } from '../../common/zod/zod.helpers.js';
import { MenuNodeSchema, type MenuNode } from '../menus/menus.mapper.js';

export type { UserResponse } from '../../common/mappers/user.mapper.js';

export const CsrfTokenSchema = z
  .object({
    token: z.string().meta({ example: 'csrf-token-example' }),
    expires_at: isoDatetime().meta({ example: '2026-01-08T00:00:00.000Z' }),
  })
  .meta({ id: 'CsrfToken' });

export const AuthContextSchema = z
  .object({
    user: UserSchema,
    permissions: z
      .array(z.string())
      .meta({ example: ['dashboard.view', 'products.view'] }),
    menus: z.array(MenuNodeSchema),
  })
  .meta({ id: 'AuthContext' });

export interface AuthContext {
  user: UserResponse;
  permissions: string[];
  menus: MenuNode[];
}

export { toUserResponse };

export function toAuthContext(
  row: UserRow,
  permissions: string[],
  menus: MenuNode[],
): AuthContext {
  return {
    user: toUserResponse(row),
    permissions,
    menus,
  };
}
