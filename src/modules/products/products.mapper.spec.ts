import { describe, expect, it } from 'vitest';
import type { ProductRow } from '../../database/schema/index.js';
import { ProductSchema, toProductResponse } from './products.mapper.js';

function row(overrides: Partial<ProductRow> = {}): ProductRow {
  return {
    id: 7,
    code: 'SKU-007',
    name: 'Indomie Goreng',
    brand: 'Indofood',
    category: 'Instant Food',
    unit: 'pcs',
    description: 'Sample product',
    price: '12500.50',
    stock: 10,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T03:04:05.000Z'),
    createdBy: 1,
    updatedBy: 2,
    ...overrides,
  };
}

describe('toProductResponse', () => {
  it('maps snake_case fields, numeric price, and nullable timestamps', () => {
    const response = toProductResponse(row());
    expect(response).toEqual({
      m_products_id: 7,
      code: 'SKU-007',
      name: 'Indomie Goreng',
      brand: 'Indofood',
      category: 'Instant Food',
      unit: 'pcs',
      description: 'Sample product',
      price: 12500.5,
      stock: 10,
      is_active: true,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-02T03:04:05.000Z',
    });
    expect(ProductSchema.parse(response)).toEqual(response);
  });

  it('returns null updated_at and nullable description', () => {
    const response = toProductResponse(
      row({ description: null, updatedAt: null, price: '0.00' }),
    );
    expect(response.updated_at).toBeNull();
    expect(response.description).toBeNull();
    expect(response.price).toBe(0);
  });
});
