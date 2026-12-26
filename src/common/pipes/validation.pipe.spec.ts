import type { ArgumentMetadata } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { BusinessException } from '../errors/business.exception.js';
import { createValidationPipe } from './validation.pipe.js';
import {
  CreateProductDto,
  UpdateProductDto,
} from '../../modules/products/products.dto.js';
import {
  MenuTreeQueryDto,
  ReorderMenusDto,
} from '../../modules/menus/menus.dto.js';

function expectValidationException(fn: () => unknown): BusinessException {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(BusinessException);
    const business = error as BusinessException;
    expect(business.status).toBe(422);
    expect(business.code).toBe('VALIDATION_ERROR');
    return business;
  }
  throw new Error('Expected BusinessException to be thrown');
}

describe('createValidationPipe (Zod)', () => {
  const pipe = createValidationPipe();

  it('trims strings and validates strict DTO fields', () => {
    const metadata: ArgumentMetadata = {
      type: 'body',
      metatype: CreateProductDto,
    };

    const parsed = pipe.transform(
      {
        code: '  SKU-1  ',
        name: '  Indomie  ',
        brand: '  Indofood  ',
        category: '  Makanan Instan  ',
        unit: '  pcs  ',
        price: 3500,
        stock: 10,
      },
      metadata,
    ) as CreateProductDto;

    expect(parsed.code).toBe('SKU-1');
    expect(parsed.name).toBe('Indomie');

    const whitespaceOnly = expectValidationException(() =>
      pipe.transform(
        {
          code: '   ',
          name: 'Indomie',
          brand: 'Indofood',
          category: 'Makanan Instan',
          unit: 'pcs',
          price: 3500,
          stock: 10,
        },
        metadata,
      ),
    );
    expect(whitespaceOnly.errors).toHaveProperty('code');
  });

  it('rejects unknown fields (strictObject) and null on non-nullable fields with 422', () => {
    const updateMeta: ArgumentMetadata = {
      type: 'body',
      metatype: UpdateProductDto,
    };

    const extraField = expectValidationException(() =>
      pipe.transform({ name: 'OK', unknown_field: 'bad' }, updateMeta),
    );
    expect(extraField.errors).toHaveProperty('unknown_field');

    const nullRequired = expectValidationException(() =>
      pipe.transform({ name: null }, updateMeta),
    );
    expect(nullRequired.errors).toHaveProperty('name');

    const nullBrand = expectValidationException(() =>
      pipe.transform({ brand: null }, updateMeta),
    );
    expect(nullBrand.errors).toHaveProperty('brand');

    const validNull = pipe.transform(
      { description: null },
      updateMeta,
    ) as UpdateProductDto;
    expect(validNull.description).toBeNull();
  });

  it('formats nested array paths and custom refine messages', () => {
    const reorderMeta: ArgumentMetadata = {
      type: 'body',
      metatype: ReorderMenusDto,
    };

    const nestedErr = expectValidationException(() =>
      pipe.transform({ items: [{ id: 0, sort_order: 1 }] }, reorderMeta),
    );
    expect(nestedErr.errors).toHaveProperty('items.0.id');

    const dupErr = expectValidationException(() =>
      pipe.transform(
        {
          items: [
            { id: 1, sort_order: 0 },
            { id: 1, sort_order: 1 },
          ],
        },
        reorderMeta,
      ),
    );
    expect(dupErr.errors).toHaveProperty('items');
  });

  it('coerces boolean query params and rejects invalid values', () => {
    const queryMeta: ArgumentMetadata = {
      type: 'query',
      metatype: MenuTreeQueryDto,
    };

    expect(
      (
        pipe.transform(
          { include_inactive: 'false' },
          queryMeta,
        ) as MenuTreeQueryDto
      ).include_inactive,
    ).toBe(false);
    expect(
      (pipe.transform({ include_inactive: '1' }, queryMeta) as MenuTreeQueryDto)
        .include_inactive,
    ).toBe(true);
    expect(
      (pipe.transform({ include_inactive: '' }, queryMeta) as MenuTreeQueryDto)
        .include_inactive,
    ).toBeUndefined();

    const invalidQuery = expectValidationException(() =>
      pipe.transform({ include_inactive: 'invalid' }, queryMeta),
    );
    expect(invalidQuery.errors).toHaveProperty('include_inactive');
  });

  it('reports unknown nested fields and multiple validation errors together', () => {
    const reorderMeta: ArgumentMetadata = {
      type: 'body',
      metatype: ReorderMenusDto,
    };
    const nestedExtra = expectValidationException(() =>
      pipe.transform(
        {
          items: [{ id: 1, sort_order: 0, extra: true }],
        },
        reorderMeta,
      ),
    );
    expect(nestedExtra.errors).toHaveProperty('items.0.extra');

    const productMeta: ArgumentMetadata = {
      type: 'body',
      metatype: UpdateProductDto,
    };
    const multiple = expectValidationException(() =>
      pipe.transform(
        { name: null, price: -1, extra_field: 'nope' },
        productMeta,
      ),
    );
    expect(multiple.errors).toHaveProperty('name');
    expect(multiple.errors).toHaveProperty('price');
    expect(multiple.errors).toHaveProperty('extra_field');
  });

  it('passes through values when no DTO metatype is present', () => {
    const value = { raw: true };
    expect(
      pipe.transform(value, {
        type: 'body',
        metatype: undefined,
      }),
    ).toBe(value);
  });
});
