import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';

export const permissions = pgTable(
  'm_permissions',
  {
    id: bigint('m_permissions_id', { mode: 'number' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    code: varchar('code', { length: 100 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    groupName: varchar('group_name', { length: 100 }).notNull(),
    description: text('description'),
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
    uniqueIndex('ux_permissions_code').on(table.code),
    index('ix_permissions_group').on(table.groupName),
    index('ix_permissions_active').on(table.isActive),
    index('ix_permissions_created_by').on(table.createdBy),
    index('ix_permissions_updated_by').on(table.updatedBy),
    index('ix_permissions_code_trgm').using(
      'gin',
      sql`${table.code} gin_trgm_ops`,
    ),
    index('ix_permissions_name_trgm').using(
      'gin',
      sql`${table.name} gin_trgm_ops`,
    ),
    index('ix_permissions_group_trgm').using(
      'gin',
      sql`${table.groupName} gin_trgm_ops`,
    ),
  ],
);

export type PermissionRow = typeof permissions.$inferSelect;
export type NewPermissionRow = typeof permissions.$inferInsert;
