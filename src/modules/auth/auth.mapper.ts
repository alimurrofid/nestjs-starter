import type { UserRow } from '../../database/schema/index.js';
import type { MenuNode } from '../rbac/menu.service.js';
import {
  toUserResponse,
  type UserResponse,
} from '../../common/mappers/user.mapper.js';

export type { UserResponse } from '../../common/mappers/user.mapper.js';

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
