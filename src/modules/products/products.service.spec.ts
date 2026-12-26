import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import type { ProductRow } from '../../database/schema/index.js';
import type { AuditService } from '../audit/audit.service.js';
import { ProductsService } from './products.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of [
    'from',
    'where',
    'limit',
    'orderBy',
    'offset',
    'set',
    'values',
    'returning',
  ]) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

function productRow(overrides: Partial<ProductRow> = {}): ProductRow {
  return {
    id: 7,
    code: 'SKU-007',
    name: 'Item',
    brand: 'Brand',
    category: 'Cat',
    unit: 'pcs',
    description: null,
    price: '100.00',
    stock: 5,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: null,
    createdBy: 1,
    updatedBy: 1,
    ...overrides,
  };
}

const actor = {
  id: 1,
  sessionId: 's1',
  username: 'admin',
  name: 'Admin',
};

describe('ProductsService.remove', () => {
  it('uses atomic DELETE ... RETURNING and throws 404 without auditing when absent', async () => {
    const deleteFn = vi.fn(() => chain([]));
    const audit = { record: vi.fn() } as unknown as AuditService;
    const service = new ProductsService(
      { db: { delete: deleteFn } } as unknown as DatabaseService,
      audit,
    );

    await expect(service.remove(99, actor)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(deleteFn).toHaveBeenCalledTimes(1);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('audits the deleted row returned by DELETE ... RETURNING', async () => {
    const row = {
      id: 7,
      code: 'SKU-007',
      name: 'Item',
      brand: 'Brand',
      category: 'Cat',
      unit: 'pcs',
      description: null,
      price: '100.00',
      stock: 5,
      isActive: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: null,
      createdBy: 1,
      updatedBy: null,
    };
    const deleteFn = vi.fn(() => chain([row]));
    const audit = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditService;
    const service = new ProductsService(
      { db: { delete: deleteFn } } as unknown as DatabaseService,
      audit,
    );

    await service.remove(7, actor);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'product.delete',
        entityId: 7,
      }),
    );
  });
});

describe('ProductsService CRUD and listing', () => {
  function makeService(options: {
    select?: ReturnType<typeof vi.fn>;
    insert?: ReturnType<typeof vi.fn>;
    update?: ReturnType<typeof vi.fn>;
    delete?: ReturnType<typeof vi.fn>;
  }) {
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = new ProductsService(
      {
        db: {
          select: options.select ?? vi.fn(),
          insert: options.insert ?? vi.fn(),
          update: options.update ?? vi.fn(),
          delete: options.delete ?? vi.fn(),
        },
      } as unknown as DatabaseService,
      audit as unknown as AuditService,
    );
    return { service, audit };
  }

  it('lists products with pagination meta and mapped rows', async () => {
    const select = vi
      .fn()
      .mockReturnValueOnce(chain([productRow({ id: 7 })]))
      .mockReturnValueOnce(chain([{ count: 21 }]));
    const { service } = makeService({ select });

    const result = await service.list({ page: 2, per_page: 10 });

    expect(result).toEqual({
      rows: [expect.objectContaining({ m_products_id: 7, price: 100 })],
      total: 21,
      page: 2,
      perPage: 10,
    });
  });

  it('returns a product or 404 on findById', async () => {
    const success = makeService({
      select: vi.fn(() => chain([productRow({ id: 7 })])),
    });
    await expect(success.service.findById(7)).resolves.toMatchObject({
      m_products_id: 7,
    });

    const missing = makeService({ select: vi.fn(() => chain([])) });
    await expect(missing.service.findById(99)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('creates a product with trimmed values and audits the mapped response', async () => {
    const created = productRow({
      id: 8,
      code: 'SKU-008',
      description: 'Desc',
      price: '12500.00',
      isActive: false,
    });
    const insertBuilder = chain([created]);
    const insert = vi.fn(() => insertBuilder);
    const { service, audit } = makeService({ insert });

    const result = await service.create(
      {
        code: 'SKU-008',
        name: 'Item',
        brand: 'Brand',
        category: 'Cat',
        unit: 'pcs',
        description: '  Desc  ',
        price: 12500,
        stock: 5,
        is_active: false,
      },
      actor,
    );

    expect(insertBuilder.values).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'SKU-008',
        description: 'Desc',
        price: '12500',
        stock: 5,
        isActive: false,
        createdBy: 1,
        updatedBy: 1,
      }),
    );
    expect(result.m_products_id).toBe(8);
    expect(audit.record).toHaveBeenCalledWith({
      actorUserId: 1,
      action: 'product.create',
      entityType: 'product',
      entityId: 8,
      after: expect.objectContaining({ m_products_id: 8, price: 12500 }),
    });
  });

  it('defaults is_active and nullable description on create', async () => {
    const insertBuilder = chain([productRow()]);
    const { service } = makeService({ insert: vi.fn(() => insertBuilder) });
    await service.create(
      {
        code: 'SKU-007',
        name: 'Item',
        brand: 'Brand',
        category: 'Cat',
        unit: 'pcs',
        price: 100,
        stock: 5,
      },
      actor,
    );
    expect(insertBuilder.values).toHaveBeenCalledWith(
      expect.objectContaining({ description: null, isActive: true }),
    );
  });

  it('maps unique create/update violations to 409 and rethrows other errors', async () => {
    const uniqueInsert = vi.fn(() => {
      throw { code: '23505' };
    });
    const unique = makeService({ insert: uniqueInsert });
    await expect(
      unique.service.create(
        {
          code: 'SKU-007',
          name: 'Item',
          brand: 'Brand',
          category: 'Cat',
          unit: 'pcs',
          price: 100,
          stock: 5,
        },
        actor,
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      errors: { code: ['Product code is already in use.'] },
    });
    expect(unique.audit.record).not.toHaveBeenCalled();

    const otherInsert = makeService({
      insert: vi.fn(() => {
        throw new Error('database offline');
      }),
    });
    await expect(
      otherInsert.service.create(
        {
          code: 'SKU-007',
          name: 'Item',
          brand: 'Brand',
          category: 'Cat',
          unit: 'pcs',
          price: 100,
          stock: 5,
        },
        actor,
      ),
    ).rejects.toThrow('database offline');
  });

  it('rejects empty and missing updates and updates fields with audit before/after', async () => {
    const emptyUpdate = vi.fn();
    const empty = makeService({
      select: vi.fn(() => chain([productRow()])),
      update: emptyUpdate,
    });
    await expect(empty.service.update(7, {}, actor)).rejects.toMatchObject({
      status: 422,
      errors: { body: ['At least one field must be provided.'] },
    });
    expect(emptyUpdate).not.toHaveBeenCalled();

    const missing = makeService({
      select: vi.fn(() => chain([])),
      update: vi.fn(),
    });
    await expect(
      missing.service.update(99, { name: 'X' }, actor),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const current = productRow({ name: 'Old', description: 'Old desc' });
    const updated = productRow({
      name: 'New',
      description: null,
      price: '250.00',
      stock: 9,
      isActive: false,
    });
    const updateBuilder = chain([updated]);
    const select = vi.fn(() => chain([current]));
    const { service, audit } = makeService({
      select,
      update: vi.fn(() => updateBuilder),
    });

    const result = await service.update(
      7,
      {
        name: 'New',
        description: '   ',
        price: 250,
        stock: 9,
        is_active: false,
      },
      actor,
    );

    expect(updateBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'New',
        description: null,
        price: '250',
        stock: 9,
        isActive: false,
        updatedBy: 1,
      }),
    );
    expect(result.name).toBe('New');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'product.update',
        entityId: 7,
        before: expect.objectContaining({ name: 'Old' }),
        after: expect.objectContaining({ name: 'New' }),
      }),
    );
  });

  it('handles update unique conflicts, missing returned row, and other errors', async () => {
    const conflict = makeService({
      select: vi.fn(() => chain([productRow()])),
      update: vi.fn(() => {
        throw { code: '23505' };
      }),
    });
    await expect(
      conflict.service.update(7, { code: 'DUP' }, actor),
    ).rejects.toMatchObject({
      status: 409,
      errors: { code: ['Product code is already in use.'] },
    });

    const missingRow = makeService({
      select: vi.fn(() => chain([productRow()])),
      update: vi.fn(() => chain([])),
    });
    await expect(
      missingRow.service.update(7, { name: 'Gone' }, actor),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const other = makeService({
      select: vi.fn(() => chain([productRow()])),
      update: vi.fn(() => {
        throw new Error('database offline');
      }),
    });
    await expect(other.service.update(7, { name: 'X' }, actor)).rejects.toThrow(
      'database offline',
    );
  });

  it('bulk deletes products and audits only when rows are deleted', async () => {
    const deleteBuilder = chain([{ id: 1 }, { id: 2 }]);
    const { service, audit } = makeService({
      delete: vi.fn(() => deleteBuilder),
    });
    await expect(service.bulkDelete({ ids: [1, 2] }, actor)).resolves.toEqual({
      deleted: 2,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'product.bulk_delete',
        entityId: null,
        after: { ids: [1, 2] },
      }),
    );

    const empty = makeService({ delete: vi.fn(() => chain([])) });
    await expect(
      empty.service.bulkDelete({ ids: [9] }, actor),
    ).resolves.toEqual({ deleted: 0 });
    expect(empty.audit.record).not.toHaveBeenCalled();
  });
});
