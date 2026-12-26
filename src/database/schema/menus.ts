import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';
import { permissions } from './permissions.js';
import { users } from './users.js';

export const menus = pgTable(
  'm_menus',
  {
    id: bigint('m_menus_id', { mode: 'number' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    code: varchar('code', { length: 50 }).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    url: varchar('url', { length: 255 }),
    icon: varchar('icon', { length: 50 }),
    parentId: bigint('parent_id', { mode: 'number' }).references(
      (): AnyPgColumn => menus.id,
      { onDelete: 'restrict' },
    ),
    permissionId: bigint('permission_id', { mode: 'number' })
      .notNull()
      .references(() => permissions.id, { onDelete: 'restrict' }),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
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
    uniqueIndex('ux_menus_code').on(table.code),
    index('ix_menus_parent_sort').on(table.parentId, table.sortOrder),
    index('ix_menus_permission').on(table.permissionId),
    index('ix_menus_created_by').on(table.createdBy),
    index('ix_menus_updated_by').on(table.updatedBy),
    index('ix_menus_code_trgm').using('gin', sql`${table.code} gin_trgm_ops`),
    index('ix_menus_name_trgm').using('gin', sql`${table.name} gin_trgm_ops`),
    check('ck_menus_url', sql`${table.url} is null or ${table.url} like '/%'`),
    check(
      'ck_menus_not_self_parent',
      sql`${table.parentId} is null or ${table.parentId} <> ${table.id}`,
    ),
  ],
);

export type MenuRow = typeof menus.$inferSelect;
export type NewMenuRow = typeof menus.$inferInsert;
