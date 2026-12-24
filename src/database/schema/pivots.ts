import {
  bigint,
  index,
  pgTable,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { permissions } from './permissions.js';
import { roles } from './roles.js';
import { users } from './users.js';

export const userRoles = pgTable(
  'r_user_roles',
  {
    id: bigint('r_user_roles_id', { mode: 'number' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: bigint('role_id', { mode: 'number' })
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: bigint('created_by', { mode: 'number' }).references(
      () => users.id,
      {
        onDelete: 'set null',
      },
    ),
    updatedAt: timestamp('updated_at', { withTimezone: true }),
    updatedBy: bigint('updated_by', { mode: 'number' }).references(
      () => users.id,
      {
        onDelete: 'set null',
      },
    ),
  },
  (table) => [
    uniqueIndex('ux_user_roles_user_role').on(table.userId, table.roleId),
    index('ix_user_roles_role').on(table.roleId),
    index('ix_user_roles_created_by').on(table.createdBy),
    index('ix_user_roles_updated_by').on(table.updatedBy),
  ],
);

export const rolePermissions = pgTable(
  'r_role_permissions',
  {
    id: bigint('r_role_permissions_id', { mode: 'number' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    roleId: bigint('role_id', { mode: 'number' })
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: bigint('permission_id', { mode: 'number' })
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: bigint('created_by', { mode: 'number' }).references(
      () => users.id,
      {
        onDelete: 'set null',
      },
    ),
    updatedAt: timestamp('updated_at', { withTimezone: true }),
    updatedBy: bigint('updated_by', { mode: 'number' }).references(
      () => users.id,
      {
        onDelete: 'set null',
      },
    ),
  },
  (table) => [
    uniqueIndex('ux_role_permissions_role_permission').on(
      table.roleId,
      table.permissionId,
    ),
    index('ix_role_permissions_permission').on(table.permissionId),
    index('ix_role_permissions_created_by').on(table.createdBy),
    index('ix_role_permissions_updated_by').on(table.updatedBy),
  ],
);

export const userPermissions = pgTable(
  'r_user_permissions',
  {
    id: bigint('r_user_permissions_id', { mode: 'number' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    permissionId: bigint('permission_id', { mode: 'number' })
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: bigint('created_by', { mode: 'number' }).references(
      () => users.id,
      {
        onDelete: 'set null',
      },
    ),
    updatedAt: timestamp('updated_at', { withTimezone: true }),
    updatedBy: bigint('updated_by', { mode: 'number' }).references(
      () => users.id,
      {
        onDelete: 'set null',
      },
    ),
  },
  (table) => [
    uniqueIndex('ux_user_permissions_user_permission').on(
      table.userId,
      table.permissionId,
    ),
    index('ix_user_permissions_permission').on(table.permissionId),
    index('ix_user_permissions_created_by').on(table.createdBy),
    index('ix_user_permissions_updated_by').on(table.updatedBy),
  ],
);

export type UserRoleRow = typeof userRoles.$inferSelect;
export type RolePermissionRow = typeof rolePermissions.$inferSelect;
export type UserPermissionRow = typeof userPermissions.$inferSelect;
