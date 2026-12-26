import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'm_users',
  {
    id: bigint('m_users_id', { mode: 'number' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    name: varchar('name', { length: 100 }).notNull(),
    username: varchar('username', { length: 50 }).notNull(),
    email: varchar('email', { length: 150 }),
    phone: varchar('phone', { length: 30 }),
    address: text('address'),
    passwordHash: text('password_hash').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdBy: bigint('created_by', { mode: 'number' }).references(
      (): AnyPgColumn => users.id,
      { onDelete: 'set null' },
    ),
    updatedAt: timestamp('updated_at', { withTimezone: true }),
    updatedBy: bigint('updated_by', { mode: 'number' }).references(
      (): AnyPgColumn => users.id,
      { onDelete: 'set null' },
    ),
  },
  (table) => [
    uniqueIndex('ux_users_username').on(sql`lower(${table.username})`),
    uniqueIndex('ux_users_email')
      .on(sql`lower(${table.email})`)
      .where(sql`${table.email} is not null`),
    index('ix_users_active').on(table.isActive),
    index('ix_users_created_by').on(table.createdBy),
    index('ix_users_updated_by').on(table.updatedBy),
    index('ix_users_name_trgm').using('gin', sql`${table.name} gin_trgm_ops`),
    index('ix_users_username_trgm').using(
      'gin',
      sql`${table.username} gin_trgm_ops`,
    ),
    index('ix_users_email_trgm').using('gin', sql`${table.email} gin_trgm_ops`),
    index('ix_users_phone_trgm').using('gin', sql`${table.phone} gin_trgm_ops`),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
