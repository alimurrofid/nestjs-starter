import { describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { DbExecutor } from '../../database/database.service.js';
import {
  acquireSuperAdminLock,
  lockAndCountOtherActiveSuperAdmins,
} from './super-admin-lock.js';

function chain(rows: unknown[]) {
  const builder: Record<string, unknown> = {};
  for (const method of ['from', 'innerJoin', 'where', 'orderBy', 'for']) {
    builder[method] = vi.fn(() => builder);
  }
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  builder.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(rows).then(resolve);
  return builder;
}

describe('super-admin-lock', () => {
  it('acquires the advisory transaction lock with a parameterless SQL statement', async () => {
    const execute = vi.fn().mockResolvedValue({ rows: [] });
    const executor = { execute } as unknown as DbExecutor;

    await acquireSuperAdminLock(executor);

    expect(execute).toHaveBeenCalledTimes(1);
    const dialect = new PgDialect();
    const compiled = dialect.sqlToQuery(
      execute.mock.calls[0]?.[0] as Parameters<typeof dialect.sqlToQuery>[0],
    );
    expect(compiled.sql).toContain('pg_advisory_xact_lock');
    expect(compiled.sql).toContain('rbac:super-admin');
    expect(compiled.params).toEqual([]);
  });

  it('locks active super-admin rows in deterministic order and counts excluding ids', async () => {
    const execute = vi.fn().mockResolvedValue({ rows: [] });
    const select = vi.fn(() =>
      chain([{ id: 1 }, { id: 2 }, { id: 2 }, { id: 3 }]),
    );
    const executor = { execute, select } as unknown as DbExecutor;

    const count = await lockAndCountOtherActiveSuperAdmins([2], executor);

    expect(count).toBe(2);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(select).toHaveBeenCalledTimes(1);
    const builder = select.mock.results[0]?.value as Record<
      string,
      ReturnType<typeof vi.fn>
    >;
    expect(builder.from).toHaveBeenCalledTimes(1);
    expect(builder.innerJoin).toHaveBeenCalledTimes(2);
    expect(builder.where).toHaveBeenCalledTimes(1);
    expect(builder.orderBy).toHaveBeenCalledTimes(1);
    expect(builder.for).toHaveBeenCalledWith('update', {
      of: expect.anything(),
    });
  });

  it('returns zero when there are no other active super-admins', async () => {
    const execute = vi.fn().mockResolvedValue({ rows: [] });
    const select = vi.fn(() => chain([]));
    const executor = { execute, select } as unknown as DbExecutor;

    await expect(
      lockAndCountOtherActiveSuperAdmins([1, 2], executor),
    ).resolves.toBe(0);
  });
});
