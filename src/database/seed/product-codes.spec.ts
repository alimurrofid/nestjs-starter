import { describe, expect, it } from 'vitest';
import { buildProductCodeSet, normalizeProductCode } from './product-codes.js';

describe('product seed code helpers', () => {
  it('matches existing product codes case-insensitively', () => {
    const existing = buildProductCodeSet(['sku-001', ' SKU-002 ']);

    expect(normalizeProductCode('SKU-001')).toBe('sku-001');
    expect(existing.has(normalizeProductCode('SKU-001'))).toBe(true);
    expect(existing.has(normalizeProductCode('sku-002'))).toBe(true);
    expect(existing.has(normalizeProductCode('SKU-003'))).toBe(false);
  });
});
