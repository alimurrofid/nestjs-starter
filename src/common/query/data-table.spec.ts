import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { users } from '../../database/schema/index.js';
import type { Database } from '../../database/database.service.js';
import { BusinessException } from '../errors/business.exception.js';
import {
  buildDataTableOrder,
  buildDataTableWhere,
  runDataTable,
  type DataTableConfig,
  type DataTableQueryDto,
} from './data-table.js';

const dialect = new PgDialect();

function compile(clause: SQL): { sql: string; params: unknown[] } {
  const query = dialect.sqlToQuery(clause);
  return { sql: query.sql, params: query.params as unknown[] };
}

const config: DataTableConfig = {
  searchable: [users.name, users.username],
  sortable: {
    name: users.name,
    username: users.username,
    created_at: users.createdAt,
  },
  filterable: {
    name: users.name,
    username: users.username,
    is_active: users.isActive,
  },
  defaultSort: 'created_at',
  defaultDir: 'desc',
  tieBreaker: users.id,
};

function query(overrides: Partial<DataTableQueryDto> = {}): DataTableQueryDto {
  return {
    page: 1,
    per_page: 10,
    ...overrides,
  };
}

function expectValidationError(fn: () => unknown): BusinessException {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(BusinessException);
    const business = error as BusinessException;
    expect(business.status).toBe(422);
    expect(business.code).toBe('VALIDATION_ERROR');
    return business;
  }
  throw new Error('Expected a BusinessException to be thrown.');
}

describe('buildDataTableWhere', () => {
  it('returns undefined when there is no search or filter', () => {
    expect(buildDataTableWhere(query(), config)).toBeUndefined();
  });

  it('builds a case-insensitive search across allowlisted columns', () => {
    const where = buildDataTableWhere(query({ search: 'admin' }), config);
    expect(where).toBeDefined();
    const sql = compile(where!);
    expect(sql.sql).toContain('ilike');
    expect(sql.params).toContain('%admin%');
  });

  it('accepts an allowlisted simple filter', () => {
    const where = buildDataTableWhere(
      query({ filters: JSON.stringify([{ id: 'is_active', value: true }]) }),
      config,
    );
    expect(where).toBeDefined();
    expect(compile(where!).params).toContain(true);
  });

  it('rejects prototype keys as filter ids (allowlist bypass)', () => {
    for (const id of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expectValidationError(() =>
        buildDataTableWhere(query({ filters: JSON.stringify([{ id, value: 'x' }]) }), config),
      );
    }
  });

  it('supports custom SQL filters for joined values', () => {
    const customConfig: DataTableConfig = {
      ...config,
      customFilters: {
        roles: sql`(select string_agg(r.name, ', ') from r_user_roles ur join m_roles r on r.id = ur.role_id where ur.user_id = ${users.id})`,
      },
    };
    const where = buildDataTableWhere(
      query({
        filters: JSON.stringify([
          { id: 'roles', value: { operator: 'contains', value: 'admin' } },
        ]),
      }),
      customConfig,
    );
    expect(where).toBeDefined();
    const compiled = compile(where!);
    expect(compiled.sql).toContain('string_agg');
    expect(compiled.params).toContain('%admin%');
  });

  it('rejects filters outside the allowlist', () => {
    expectValidationError(() =>
      buildDataTableWhere(
        query({ filters: JSON.stringify([{ id: 'password_hash', value: 'x' }]) }),
        config,
      ),
    );
  });

  it('supports the explicit in operator', () => {
    const where = buildDataTableWhere(
      query({
        filters: JSON.stringify([
          { id: 'is_active', value: { operator: 'in', value: [true, false] } },
        ]),
      }),
      config,
    );
    expect(where).toBeDefined();
    const sql = compile(where!);
    expect(sql.sql).toContain(' in (');
    expect(sql.params).toEqual(expect.arrayContaining([true, false]));
  });

  it('supports the explicit notIn operator', () => {
    const where = buildDataTableWhere(
      query({
        filters: JSON.stringify([{ id: 'is_active', value: { operator: 'notIn', value: [false] } }]),
      }),
      config,
    );
    expect(compile(where!).sql).toContain(' not in (');
  });

  it('supports a plain array value as in', () => {
    const where = buildDataTableWhere(
      query({ filters: JSON.stringify([{ id: 'is_active', value: [true] }]) }),
      config,
    );
    expect(compile(where!).params).toContain(true);
  });

  it('rejects an empty in list', () => {
    expectValidationError(() =>
      buildDataTableWhere(
        query({ filters: JSON.stringify([{ id: 'is_active', value: [] }]) }),
        config,
      ),
    );
  });

  it('rejects unsupported operators', () => {
    expectValidationError(() =>
      buildDataTableWhere(
        query({
          filters: JSON.stringify([{ id: 'name', value: { operator: 'regex', value: 'x' } }]),
        }),
        config,
      ),
    );
  });

  it('rejects operators that require a value when value is missing', () => {
    for (const operator of [
      'contains',
      'startsWith',
      'endsWith',
      'equals',
      'notEquals',
      'gt',
      'gte',
      'lt',
      'lte',
      'in',
      'notIn',
    ]) {
      expectValidationError(() =>
        buildDataTableWhere(
          query({
            filters: JSON.stringify([{ id: 'name', value: { operator } }]),
          }),
          config,
        ),
      );
    }
  });

  it('rejects between without from and to', () => {
    expectValidationError(() =>
      buildDataTableWhere(
        query({ filters: JSON.stringify([{ id: 'name', value: { operator: 'between', from: 'a' } }]) }),
        config,
      ),
    );
  });

  it('supports blank and notBlank', () => {
    const blank = buildDataTableWhere(
      query({ filters: JSON.stringify([{ id: 'name', value: null }]) }),
      config,
    );
    expect(compile(blank!).sql).toContain('is null');

    const notBlank = buildDataTableWhere(
      query({ filters: JSON.stringify([{ id: 'name', value: { operator: 'notBlank' } }]) }),
      config,
    );
    expect(compile(notBlank!).sql).toContain('is not null');
  });

  it('rejects malformed JSON and non-array payloads', () => {
    expectValidationError(() => buildDataTableWhere(query({ filters: '{' }), config));
    expectValidationError(() =>
      buildDataTableWhere(query({ filters: JSON.stringify({ id: 'name' }) }), config),
    );
  });

  it('rejects filters larger than 8 KB', () => {
    const filters = JSON.stringify([{ id: 'name', value: 'a'.repeat(9000) }]);
    expectValidationError(() => buildDataTableWhere(query({ filters }), config));
  });

  it('rejects unknown keys inside a filter object', () => {
    expectValidationError(() =>
      buildDataTableWhere(
        query({ filters: JSON.stringify([{ id: 'name', value: 'x', extra: true }]) }),
        config,
      ),
    );
  });
});

describe('buildDataTableOrder', () => {
  it('uses the default sort and tie breaker', () => {
    const order = buildDataTableOrder(query(), config);
    expect(order).toHaveLength(2);
    expect(compile(order[0]!).sql).toContain('desc');
  });

  it('supports an allowlisted sort', () => {
    const order = buildDataTableOrder(query({ sort: 'name', dir: 'asc' }), config);
    expect(compile(order[0]!).sql).toContain('asc');
  });

  it('rejects prototype keys as sort keys', () => {
    expectValidationError(() => buildDataTableOrder(query({ sort: 'constructor' }), config));
  });

  it('rejects sorts outside the allowlist', () => {
    expectValidationError(() => buildDataTableOrder(query({ sort: 'password_hash' }), config));
  });

  it('supports a custom SQL sort', () => {
    const customConfig: DataTableConfig = {
      ...config,
      customSort: {
        roles: sql`(select string_agg(r.name, ', ') from r_user_roles ur join m_roles r on r.id = ur.role_id where ur.user_id = ${users.id})`,
      },
    };

    const order = buildDataTableOrder(query({ sort: 'roles', dir: 'desc' }), customConfig);
    expect(order).toHaveLength(2);
    const compiled = compile(order[0]!);
    expect(compiled.sql).toContain('string_agg');
    expect(compiled.sql).toContain('desc');
    expect(compile(order[1]!).sql).toContain('desc');
  });

  it('prefers a custom sort over a column with the same key', () => {
    const customConfig: DataTableConfig = {
      ...config,
      customSort: {
        name: sql`(select count(*) from r_user_roles ur where ur.user_id = ${users.id})`,
      },
    };

    const compiled = compile(buildDataTableOrder(query({ sort: 'name', dir: 'asc' }), customConfig)[0]!);
    expect(compiled.sql).toContain('count(*)');
  });

  it('rejects prototype keys as custom sort keys', () => {
    const customConfig: DataTableConfig = {
      ...config,
      customSort: {
        roles: sql`(select string_agg(r.name, ', ') from r_user_roles ur join m_roles r on r.id = ur.role_id where ur.user_id = ${users.id})`,
      },
    };
    for (const sort of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expectValidationError(() => buildDataTableOrder(query({ sort }), customConfig));
    }
  });
});

describe('filter operators', () => {
  function whereFor(value: unknown): SQL {
    const where = buildDataTableWhere(
      query({ filters: JSON.stringify([{ id: 'name', value }]) }),
      config,
    );
    expect(where).toBeDefined();
    return where!;
  }

  it('supports startsWith, endsWith, and notEquals', () => {
    expect(compile(whereFor({ operator: 'startsWith', value: 'adm' })).sql).toContain('ilike');
    expect(compile(whereFor({ operator: 'endsWith', value: 'min' })).sql).toContain('ilike');
    expect(compile(whereFor({ operator: 'notEquals', value: 'x' })).sql).toContain('<>');
  });

  it('supports gt, gte, lt, and lte', () => {
    expect(compile(whereFor({ operator: 'gt', value: 1 })).sql).toContain('>');
    expect(compile(whereFor({ operator: 'gte', value: 1 })).sql).toContain('>=');
    expect(compile(whereFor({ operator: 'lt', value: 1 })).sql).toContain('<');
    expect(compile(whereFor({ operator: 'lte', value: 1 })).sql).toContain('<=');
  });

  it('supports between with from and to', () => {
    const compiled = compile(whereFor({ operator: 'between', from: 1, to: 5 }));
    expect(compiled.sql).toContain('>=');
    expect(compiled.params).toEqual(expect.arrayContaining([1, 5]));
  });

  it('treats equals null as IS NULL and notEquals null as IS NOT NULL', () => {
    expect(compile(whereFor({ operator: 'equals', value: null })).sql).toContain('is null');
    expect(compile(whereFor({ operator: 'notEquals', value: null })).sql).toContain('is not null');
  });

  it('escapes LIKE wildcards in search input', () => {
    const where = buildDataTableWhere(query({ search: '50%_off' }), config);
    expect(compile(where!).params).toContain('%50\\%\\_off%');
  });
});

function buildChain(result: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const method of ['from', 'where', 'orderBy', 'limit', 'offset']) {
    chain[method] = vi.fn(() => chain);
  }
  chain.then = (onFulfilled: (value: unknown[]) => unknown) =>
    Promise.resolve(result).then(onFulfilled);
  return chain;
}

describe('runDataTable', () => {
  it('returns rows and pagination metadata with filters', async () => {
    const rowsChain = buildChain([{ id: 1 }]);
    const countChain = buildChain([{ count: 3 }]);
    const db = {
      select: vi.fn().mockReturnValueOnce(rowsChain).mockReturnValueOnce(countChain),
    } as unknown as Database;

    const result = await runDataTable<{ id: number }>({
      db,
      table: users,
      query: query({ page: 2, per_page: 10, search: 'admin' }),
      config,
    });

    expect(result).toEqual({ rows: [{ id: 1 }], total: 3, page: 2, perPage: 10 });
    expect((rowsChain.offset as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith(10);
    expect((countChain.where as ReturnType<typeof vi.fn>)).toHaveBeenCalled();
  });

  it('skips the where clause when there is no search or filter', async () => {
    const rowsChain = buildChain([]);
    const countChain = buildChain([{ count: 0 }]);
    const db = {
      select: vi.fn().mockReturnValueOnce(rowsChain).mockReturnValueOnce(countChain),
    } as unknown as Database;

    const result = await runDataTable({
      db,
      table: users,
      query: query({ page: 1, per_page: 10 }),
      config,
    });

    expect(result.total).toBe(0);
    expect(countChain.where).not.toHaveBeenCalled();
  });
});
