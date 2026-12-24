import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service.js';
import type { AuditService } from '../audit/audit.service.js';
import { ProductsService } from './products.service.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of ['where', 'returning']) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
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
