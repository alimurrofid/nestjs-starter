import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';

export const products = pgTable(
  'm_products',
  {
    id: bigint('m_products_id', { mode: 'number' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    code: varchar('code', { length: 50 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    brand: varchar('brand', { length: 100 }).notNull(),
    category: varchar('category', { length: 100 }).notNull(),
    unit: varchar('unit', { length: 30 }).notNull(),
    description: text('description'),
    price: numeric('price', { precision: 15, scale: 2 }).notNull().default('0'),
    stock: integer('stock').notNull().default(0),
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
    uniqueIndex('ux_products_code').on(sql`lower(${table.code})`),
    index('ix_products_category').on(table.category),
    index('ix_products_created_by').on(table.createdBy),
    index('ix_products_updated_by').on(table.updatedBy),
    index('ix_products_code_trgm').using(
      'gin',
      sql`${table.code} gin_trgm_ops`,
    ),
    index('ix_products_name_trgm').using(
      'gin',
      sql`${table.name} gin_trgm_ops`,
    ),
    index('ix_products_brand_trgm').using(
      'gin',
      sql`${table.brand} gin_trgm_ops`,
    ),
    index('ix_products_category_trgm').using(
      'gin',
      sql`${table.category} gin_trgm_ops`,
    ),
    check('ck_products_price', sql`${table.price} >= 0`),
    check('ck_products_stock', sql`${table.stock} >= 0`),
  ],
);

export type ProductRow = typeof products.$inferSelect;
export type NewProductRow = typeof products.$inferInsert;
