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

export const roles = pgTable(
  'm_roles',
  {
    id: bigint('m_roles_id', { mode: 'number' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    code: varchar('code', { length: 50 }).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    isSuperAdmin: boolean('is_super_admin').notNull().default(false),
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
    uniqueIndex('ux_roles_code').on(table.code),
    uniqueIndex('ux_roles_single_super_admin')
      .on(table.isSuperAdmin)
      .where(sql`${table.isSuperAdmin} = true`),
    index('ix_roles_active').on(table.isActive),
    index('ix_roles_created_by').on(table.createdBy),
    index('ix_roles_updated_by').on(table.updatedBy),
    index('ix_roles_code_trgm').using('gin', sql`${table.code} gin_trgm_ops`),
    index('ix_roles_name_trgm').using('gin', sql`${table.name} gin_trgm_ops`),
  ],
);

export type RoleRow = typeof roles.$inferSelect;
export type NewRoleRow = typeof roles.$inferInsert;
