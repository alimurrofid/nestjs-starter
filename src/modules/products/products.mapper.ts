import { z } from 'zod';
import type { ProductRow } from '../../database/schema/index.js';
import { isoDatetime } from '../../common/zod/zod.helpers.js';

export const ProductSchema = z
  .object({
    m_products_id: z.number().int().meta({ example: 1 }),
    code: z.string().meta({ example: 'SKU-001' }),
    name: z.string().meta({ example: 'Indomie Goreng' }),
    brand: z.string().nullable().meta({ example: 'Indofood' }),
    category: z.string().nullable().meta({ example: 'Makanan Instan' }),
    unit: z.string().nullable().meta({ example: 'pcs' }),
    description: z.string().nullable().meta({ example: 'Produk contoh SKU-001' }),
    price: z.number().meta({ example: 3500 }),
    stock: z.number().int().meta({ example: 100 }),
    is_active: z.boolean().meta({ example: true }),
    created_at: isoDatetime().meta({ example: '2026-01-01T00:00:00.000Z' }),
    updated_at: isoDatetime().nullable().meta({ example: null }),
  })
  .meta({ id: 'Product' });

export type ProductResponse = z.infer<typeof ProductSchema>;

export function toProductResponse(row: ProductRow): ProductResponse {
  return {
    m_products_id: row.id,
    code: row.code,
    name: row.name,
    brand: row.brand,
    category: row.category,
    unit: row.unit,
    description: row.description,
    price: Number(row.price),
    stock: row.stock,
    is_active: row.isActive,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt?.toISOString() ?? null,
  };
}
