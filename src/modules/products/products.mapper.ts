import type { ProductRow } from '../../database/schema/index.js';

export interface ProductResponse {
  m_products_id: number;
  code: string;
  name: string;
  brand: string | null;
  category: string | null;
  unit: string | null;
  description: string | null;
  price: number;
  stock: number;
  is_active: boolean;
  created_at: string;
  updated_at: string | null;
}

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
