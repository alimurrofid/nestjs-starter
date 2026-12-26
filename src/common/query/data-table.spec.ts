import { describe, expect, it, vi } from 'vitest';
import { sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { products, users } from '../../database/schema/index.js';
import type { Database } from '../../database/database.service.js';
import { BusinessException } from '../errors/business.exception.js';
import {
  buildDataTableOrder,
  buildDataTableWhere,
  escapeLike,
  runDataTable,
  type DataTableConfig,
  type DataTableQueryDto,
} from './data-table.js';
import { DataTableQuerySchema } from '../dto/data-table-query.dto.js';
import { env } from '../../config/env.js';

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
    phone: users.phone,
    created_at: users.createdAt,
  },
  filterable: {
    id: users.id,
    name: users.name,
    username: users.username,
    phone: users.phone,
    is_active: users.isActive,
    last_login_at: users.lastLoginAt,
    created_at: users.createdAt,
    stock: products.stock,
    price: products.price,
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
    for (const id of [
      'constructor',
      '__proto__',
      'toString',
      'hasOwnProperty',
    ]) {
      expectValidationError(() =>
        buildDataTableWhere(
          query({ filters: JSON.stringify([{ id, value: 'x' }]) }),
          config,
        ),
      );
    }
  });

  it('supports custom SQL filters for joined values', () => {
    const customConfig: DataTableConfig = {
      ...config,
      customFilters: {
        roles: sql`(select string_agg(r.name, ', ') from r_user_roles ur join m_roles r on r.m_roles_id = ur.role_id where ur.user_id = ${users.id})`,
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
        query({
          filters: JSON.stringify([{ id: 'password_hash', value: 'x' }]),
        }),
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
        filters: JSON.stringify([
          { id: 'is_active', value: { operator: 'notIn', value: [false] } },
        ]),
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
          filters: JSON.stringify([
            { id: 'name', value: { operator: 'regex', value: 'x' } },
          ]),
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
        query({
          filters: JSON.stringify([
            { id: 'name', value: { operator: 'between', from: 'a' } },
          ]),
        }),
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
      query({
        filters: JSON.stringify([
          { id: 'name', value: { operator: 'notBlank' } },
        ]),
      }),
      config,
    );
    expect(compile(notBlank!).sql).toContain('is not null');
  });

  it('rejects malformed JSON and non-array payloads', () => {
    expectValidationError(() =>
      buildDataTableWhere(query({ filters: '{' }), config),
    );
    expectValidationError(() =>
      buildDataTableWhere(
        query({ filters: JSON.stringify({ id: 'name' }) }),
        config,
      ),
    );
  });

  it('rejects filters larger than 8 KB', () => {
    const filters = JSON.stringify([{ id: 'name', value: 'a'.repeat(9000) }]);
    expectValidationError(() =>
      buildDataTableWhere(query({ filters }), config),
    );
  });

  it('rejects unknown keys inside a filter object', () => {
    expectValidationError(() =>
      buildDataTableWhere(
        query({
          filters: JSON.stringify([{ id: 'name', value: 'x', extra: true }]),
        }),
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
    const order = buildDataTableOrder(
      query({ sort: 'name', dir: 'asc' }),
      config,
    );
    expect(compile(order[0]!).sql).toContain('asc');
  });

  it('rejects prototype keys as sort keys', () => {
    expectValidationError(() =>
      buildDataTableOrder(query({ sort: 'constructor' }), config),
    );
  });

  it('rejects sorts outside the allowlist', () => {
    expectValidationError(() =>
      buildDataTableOrder(query({ sort: 'password_hash' }), config),
    );
  });

  it('supports a custom SQL sort', () => {
    const customConfig: DataTableConfig = {
      ...config,
      customSort: {
        roles: sql`(select string_agg(r.name, ', ') from r_user_roles ur join m_roles r on r.m_roles_id = ur.role_id where ur.user_id = ${users.id})`,
      },
    };

    const order = buildDataTableOrder(
      query({ sort: 'roles', dir: 'desc' }),
      customConfig,
    );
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

    const compiled = compile(
      buildDataTableOrder(
        query({ sort: 'name', dir: 'asc' }),
        customConfig,
      )[0]!,
    );
    expect(compiled.sql).toContain('count(*)');
  });

  it('rejects prototype keys as custom sort keys', () => {
    const customConfig: DataTableConfig = {
      ...config,
      customSort: {
        roles: sql`(select string_agg(r.name, ', ') from r_user_roles ur join m_roles r on r.m_roles_id = ur.role_id where ur.user_id = ${users.id})`,
      },
    };
    for (const sort of [
      'constructor',
      '__proto__',
      'toString',
      'hasOwnProperty',
    ]) {
      expectValidationError(() =>
        buildDataTableOrder(query({ sort }), customConfig),
      );
    }
  });
});

describe('filter operators', () => {
  function whereFor(value: unknown, id = 'name'): SQL {
    const where = buildDataTableWhere(
      query({ filters: JSON.stringify([{ id, value }]) }),
      config,
    );
    expect(where).toBeDefined();
    return where!;
  }

  it('supports startsWith, endsWith, and notEquals', () => {
    expect(
      compile(whereFor({ operator: 'startsWith', value: 'adm' })).sql,
    ).toContain('ilike');
    expect(
      compile(whereFor({ operator: 'endsWith', value: 'min' })).sql,
    ).toContain('ilike');
    expect(
      compile(whereFor({ operator: 'notEquals', value: 'x' })).sql,
    ).toContain('<>');
  });

  it('supports gt, gte, lt, and lte', () => {
    expect(
      compile(whereFor({ operator: 'gt', value: 1 }, 'stock')).sql,
    ).toContain('>');
    expect(
      compile(whereFor({ operator: 'gte', value: 1 }, 'stock')).sql,
    ).toContain('>=');
    expect(
      compile(whereFor({ operator: 'lt', value: 1 }, 'stock')).sql,
    ).toContain('<');
    expect(
      compile(whereFor({ operator: 'lte', value: 1 }, 'stock')).sql,
    ).toContain('<=');
  });

  it('supports between with from and to', () => {
    const compiled = compile(
      whereFor({ operator: 'between', from: 1, to: 5 }, 'stock'),
    );
    expect(compiled.sql).toContain('>=');
    expect(compiled.params).toEqual(expect.arrayContaining([1, 5]));
  });

  it('treats equals null as IS NULL and notEquals null as IS NOT NULL', () => {
    expect(
      compile(whereFor({ operator: 'equals', value: null })).sql,
    ).toContain('is null');
    expect(
      compile(whereFor({ operator: 'notEquals', value: null })).sql,
    ).toContain('is not null');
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
  // oxlint-disable-next-line unicorn/no-thenable -- thenable mock for Drizzle query chains
  chain.then = (onFulfilled: (value: unknown[]) => unknown) =>
    Promise.resolve(result).then(onFulfilled);
  return chain;
}

describe('runDataTable', () => {
  it('returns rows and pagination metadata with filters', async () => {
    const rowsChain = buildChain([{ id: 1 }]);
    const countChain = buildChain([{ count: 3 }]);
    const db = {
      select: vi
        .fn()
        .mockReturnValueOnce(rowsChain)
        .mockReturnValueOnce(countChain),
    } as unknown as Database;

    const result = await runDataTable<{ id: number }>({
      db,
      table: users,
      query: query({ page: 2, per_page: 10, search: 'admin' }),
      config,
    });

    expect(result).toEqual({
      rows: [{ id: 1 }],
      total: 3,
      page: 2,
      perPage: 10,
    });
    expect(rowsChain.offset as ReturnType<typeof vi.fn>).toHaveBeenCalledWith(
      10,
    );
    expect(countChain.where as ReturnType<typeof vi.fn>).toHaveBeenCalled();
  });

  it('passes explicit column projection to select when provided', async () => {
    const rowsChain = buildChain([{ id: 1 }]);
    const countChain = buildChain([{ count: 1 }]);
    const db = {
      select: vi
        .fn()
        .mockReturnValueOnce(rowsChain)
        .mockReturnValueOnce(countChain),
    } as unknown as Database;
    const columns = { id: users.id, name: users.name };

    await runDataTable({
      db,
      table: users,
      columns,
      query: query(),
      config,
    });

    expect(db.select).toHaveBeenNthCalledWith(1, columns);
  });

  it('skips the where clause when there is no search or filter', async () => {
    const rowsChain = buildChain([]);
    const countChain = buildChain([{ count: 0 }]);
    const db = {
      select: vi
        .fn()
        .mockReturnValueOnce(rowsChain)
        .mockReturnValueOnce(countChain),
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

describe('DataTable regressions and typed filters', () => {
  function compileFilter(id: string, value: unknown) {
    const where = buildDataTableWhere(
      query({ filters: JSON.stringify([{ id, value }]) }),
      config,
    );
    expect(where).toBeDefined();
    return compile(where!);
  }

  it('normalizes empty query strings on DataTableQueryDto', () => {
    const dto = DataTableQuerySchema.parse({
      page: '',
      per_page: '  ',
      search: '',
      sort: '',
      dir: '',
      filters: '',
    });
    expect(dto.page).toBe(1);
    expect(dto.per_page).toBe(10);
    expect(dto.search).toBeUndefined();
    expect(dto.sort).toBeUndefined();
    expect(dto.dir).toBeUndefined();
    expect(dto.filters).toBeUndefined();
  });

  it('validates and coerces integer, numeric, boolean, and date filters with errors.filters', () => {
    const intErr = expectValidationError(() =>
      compileFilter('stock', { operator: 'gt', value: 'abc' }),
    );
    expect(intErr.errors).toHaveProperty('filters');

    expectValidationError(() =>
      compileFilter('stock', { operator: 'equals', value: 1.5 }),
    );
    expect(
      compileFilter('stock', { operator: 'gte', value: '42' }).params,
    ).toContain(42);
    expect(
      compileFilter('price', { operator: 'lte', value: '19.95' }).params,
    ).toContain(19.95);

    expectValidationError(() =>
      compileFilter('is_active', { operator: 'equals', value: 'maybe' }),
    );
    expectValidationError(() =>
      compileFilter('is_active', { operator: 'gt', value: true }),
    );
    expect(
      compileFilter('is_active', { operator: 'equals', value: 'false' }).params,
    ).toContain(false);

    expectValidationError(() =>
      compileFilter('created_at', { operator: 'equals', value: 'not-a-date' }),
    );
    const dayRange = compileFilter('created_at', {
      operator: 'equals',
      value: '2026-01-15',
    });
    expect(dayRange.sql).toContain('::timestamptz');
    expect(dayRange.params).toEqual([
      '2026-01-15T00:00:00.000Z',
      '2026-01-16T00:00:00.000Z',
    ]);
  });

  it('handles NULL three-valued logic cleanly for nullable columns', () => {
    const inWithNull = compileFilter('phone', {
      operator: 'in',
      value: [null, '0812'],
    });
    expect(inWithNull.sql).toContain('is null');
    expect(inWithNull.sql).toContain('in');

    const inOnlyNull = compileFilter('phone', {
      operator: 'in',
      value: [null],
    });
    expect(inOnlyNull.sql).toContain('is null');

    const notInNonNull = compileFilter('phone', {
      operator: 'notIn',
      value: ['0812'],
    });
    expect(notInNonNull.sql).toContain('is null');
    expect(notInNonNull.sql).toContain('not in');

    const notInWithNull = compileFilter('phone', {
      operator: 'notIn',
      value: [null, '0812'],
    });
    expect(notInWithNull.sql).toContain('is not null');
    expect(notInWithNull.sql).toContain('not in');

    expect(
      compileFilter('phone', { operator: 'notEquals', value: '0812' }).sql,
    ).toContain('is distinct from');

    const dateBlank = compileFilter('last_login_at', { operator: 'blank' });
    expect(dateBlank.sql).toContain('is null');
    expect(dateBlank.sql).not.toContain("::text = ''");
  });

  it('emits NULLS LAST only for nullable sort columns', () => {
    const nullableOrder = compile(
      sql.join(
        buildDataTableOrder(query({ sort: 'phone', dir: 'asc' }), config),
        sql`, `,
      ),
    );
    expect(nullableOrder.sql.toLowerCase()).toContain('nulls last');

    const nonNullOrder = compile(
      sql.join(
        buildDataTableOrder(query({ sort: 'name', dir: 'asc' }), config),
        sql`, `,
      ),
    );
    expect(nonNullOrder.sql.toLowerCase()).not.toContain('nulls last');

    const nullableDesc = compile(
      sql.join(
        buildDataTableOrder(query({ sort: 'phone', dir: 'desc' }), config),
        sql`, `,
      ),
    );
    expect(nullableDesc.sql.toLowerCase()).toContain('desc nulls last');
  });

  it('covers date, bigint, spec-based custom filter/sort, and schema edge rejections', () => {
    // Custom spec filter/sort & function custom filter
    const specConfig: DataTableConfig = {
      ...config,
      sortable: {
        ...config.sortable,
        customSpecSort: { expression: users.phone, nullable: true },
      },
      customSort: {
        aggSort: { expression: sql`lower(${users.name})`, nullable: true },
      },
      customFilters: {
        specInt: {
          expression: products.stock,
          type: 'integer',
          nullable: false,
        },
        fnFilter: (f) => sql`${users.name} = ${String(f.value ?? '')}`,
      },
    };
    expect(
      compile(
        buildDataTableWhere(
          query({
            filters: JSON.stringify([
              {
                id: 'specInt',
                value: { operator: 'between', from: 1, to: 10 },
              },
              { id: 'fnFilter', value: { operator: 'equals', value: 'Ali' } },
            ]),
          }),
          specConfig,
        )!,
      ).params,
    ).toEqual([1, 10, 'Ali']);
    expect(
      compile(
        sql.join(
          buildDataTableOrder(
            query({ sort: 'customSpecSort', dir: 'asc' }),
            specConfig,
          ),
          sql`, `,
        ),
      ).sql.toLowerCase(),
    ).toContain('nulls last');
    expect(
      compile(
        sql.join(
          buildDataTableOrder(
            query({ sort: 'aggSort', dir: 'desc' }),
            specConfig,
          ),
          sql`, `,
        ),
      ).sql.toLowerCase(),
    ).toContain('nulls last');

    // Date operators: ISO datetime, null equals/notEquals, dateOnly notEquals, between, gt/gte/lt/lte, in/notIn
    expect(
      compileFilter('created_at', { operator: 'equals', value: null }).sql,
    ).toContain('is null');
    expect(
      compileFilter('created_at', {
        operator: 'equals',
        value: '2026-01-15T10:00:00.000Z',
      }).sql,
    ).toContain('::timestamptz');
    expect(
      compileFilter('last_login_at', { operator: 'notEquals', value: null })
        .sql,
    ).toContain('is not null');
    expect(
      compileFilter('last_login_at', {
        operator: 'notEquals',
        value: '2026-01-15',
      }).sql,
    ).toContain('is null');
    expect(
      compileFilter('created_at', {
        operator: 'notEquals',
        value: '2026-01-15T10:00:00.000Z',
      }).sql,
    ).toContain('<>');
    expect(
      compileFilter('last_login_at', {
        operator: 'between',
        from: '2026-01-01',
        to: '2026-01-05',
      }).params.length,
    ).toBe(2);
    expect(
      compileFilter('created_at', { operator: 'gt', value: '2026-01-01' }).sql,
    ).toContain('>=');
    expect(
      compileFilter('created_at', {
        operator: 'gte',
        value: '2026-01-01T00:00:00Z',
      }).sql,
    ).toContain('>=');
    expect(
      compileFilter('created_at', { operator: 'lt', value: '2026-01-02' }).sql,
    ).toContain('<');
    expect(
      compileFilter('created_at', { operator: 'lte', value: '2026-01-02' }).sql,
    ).toContain('<');
    expect(
      compileFilter('last_login_at', {
        operator: 'in',
        value: [null, '2026-01-02T00:00:00Z'],
      }).sql,
    ).toContain('is null');
    expect(
      compileFilter('last_login_at', {
        operator: 'notIn',
        value: ['2026-01-02T00:00:00Z'],
      }).sql,
    ).toContain('not in');
    expect(
      compileFilter('last_login_at', {
        operator: 'notIn',
        value: [null, '2026-01-02T00:00:00Z'],
      }).sql,
    ).toContain('is not null');
    expect(
      compileFilter('last_login_at', { operator: 'notIn', value: [null] }).sql,
    ).toContain('is not null');
    expectValidationError(() =>
      compileFilter('created_at', { operator: 'contains', value: '2026' }),
    );
    expectValidationError(() =>
      compileFilter('created_at', { operator: 'equals', value: 123 }),
    );

    // Bigint & integer/numeric bounds + null lists
    expect(
      compileFilter('id', { operator: 'equals', value: '9007199254740991' })
        .params,
    ).toContain(9007199254740991);
    expectValidationError(() =>
      compileFilter('id', { operator: 'equals', value: '9007199254740992' }),
    );
    expectValidationError(() =>
      compileFilter('stock', { operator: 'gt', value: 3_000_000_000 }),
    );
    expectValidationError(() =>
      compileFilter('stock', { operator: 'equals', value: '' }),
    );
    expectValidationError(() =>
      compileFilter('stock', { operator: 'in', value: ['bad'] }),
    );
    expect(
      compileFilter('stock', { operator: 'in', value: [1, 2] }).params,
    ).toEqual([1, 2]);
    expect(
      compileFilter('stock', { operator: 'notIn', value: [null, 2] }).sql,
    ).toContain('is not null');

    // Boolean lists & string/schema validation rejections
    expect(
      compileFilter('is_active', { operator: 'in', value: [null, 'true'] }).sql,
    ).toContain('is null');
    expect(
      compileFilter('is_active', { operator: 'equals', value: null }).sql,
    ).toContain('is null');
    expect(compileFilter('is_active', { operator: 'notBlank' }).sql).toContain(
      'is not null',
    );
    expectValidationError(() =>
      compileFilter('name', { operator: 'equals', value: true }),
    );
    expectValidationError(() =>
      compileFilter('name', { operator: 'in', value: [true] }),
    );
    expectValidationError(() =>
      compileFilter('name', { operator: 'between', from: true, to: 'z' }),
    );
    expectValidationError(() =>
      compileFilter('name', { operator: 'blank', value: 'x' }),
    );
    expectValidationError(() =>
      compileFilter('stock', { operator: 'between', from: 1, to: 5, value: 2 }),
    );
    expectValidationError(() =>
      compileFilter('name', { operator: 'in', value: 'not-array' }),
    );
    expectValidationError(() =>
      compileFilter('name', { operator: 'contains', value: 123 }),
    );
    expectValidationError(() => compileFilter('stock', { operator: 'gt' }));
    expectValidationError(() =>
      compileFilter('name', { operator: 'equals', value: ['bad'] }),
    );
  });

  it('rejects calendar date rollovers, invalid time/offset bounds, and treats naive datetimes as UTC', () => {
    for (const invalidDate of [
      '2026-02-31',
      '2025-02-29',
      '2026-04-31T10:00:00Z',
      '2026-01-15T25:00:00Z',
      '2026-01-15T10:60:00Z',
      '2026-01-15T10:00:00+25:00',
    ]) {
      expectValidationError(() =>
        compileFilter('created_at', { operator: 'equals', value: invalidDate }),
      );
    }

    // Leap day is valid
    expect(
      compileFilter('created_at', { operator: 'equals', value: '2024-02-29' })
        .params,
    ).toEqual(['2024-02-29T00:00:00.000Z', '2024-03-01T00:00:00.000Z']);

    // Naive datetime must always be interpreted as UTC
    expect(
      compileFilter('created_at', {
        operator: 'equals',
        value: '2026-01-15T10:30:00',
      }).params,
    ).toEqual(['2026-01-15T10:30:00.000Z']);

    expect(
      compileFilter('created_at', {
        operator: 'equals',
        value: '2026-01-15 10:30',
      }).params,
    ).toEqual(['2026-01-15T10:30:00.000Z']);
  });

  it('builds [start, nextDay) ranges for date-only in/notIn filters and validates between/blank bounds', () => {
    const inDates = compileFilter('last_login_at', {
      operator: 'in',
      value: ['2026-01-15', '2026-01-20T12:00:00Z', null],
    });
    expect(inDates.sql).toContain('is null');
    expect(inDates.sql).toContain(' in (');
    expect(inDates.sql).toContain('>=');
    expect(inDates.sql).toContain('<');
    expect(inDates.params).toEqual([
      '2026-01-20T12:00:00.000Z',
      '2026-01-15T00:00:00.000Z',
      '2026-01-16T00:00:00.000Z',
    ]);

    const notInDates = compileFilter('created_at', {
      operator: 'notIn',
      value: ['2026-01-15'],
    });
    expect(notInDates.sql).toContain('<');
    expect(notInDates.sql).toContain('>=');
    expect(notInDates.params).toEqual([
      '2026-01-15T00:00:00.000Z',
      '2026-01-16T00:00:00.000Z',
    ]);

    const notInNullableWithNull = compileFilter('last_login_at', {
      operator: 'notIn',
      value: ['2026-01-15', null],
    });
    expect(notInNullableWithNull.sql).toContain('is not null');
    expect(notInNullableWithNull.params).toEqual([
      '2026-01-15T00:00:00.000Z',
      '2026-01-16T00:00:00.000Z',
    ]);

    expectValidationError(() =>
      compileFilter('created_at', {
        operator: 'between',
        from: '2026-01-10',
        to: '2026-01-05',
      }),
    );
    expectValidationError(() =>
      compileFilter('stock', { operator: 'between', from: 10, to: 5 }),
    );
    expectValidationError(() =>
      compileFilter('name', { operator: 'blank', from: 'a' }),
    );
    expectValidationError(() =>
      compileFilter('name', { operator: 'notBlank', to: 'z' }),
    );
  });

  it('escapes LIKE metacharacters for search and filter values', () => {
    expect(escapeLike('a\\b%c_d')).toBe('a\\\\b\\%c\\_d');

    const contains = compileFilter('name', {
      operator: 'contains',
      value: '50%_off\\',
    });
    expect(contains.params).toContain('%50\\%\\_off\\\\%');
    const search = buildDataTableWhere(query({ search: 'a_b%c\\d' }), config);
    expect(compile(search!).params).toContain('%a\\_b\\%c\\\\d%');
  });

  it('rejects in/notIn lists larger than 100 values and validates filter structure', () => {
    const tooMany = Array.from({ length: 101 }, (_, index) => index);
    expectValidationError(() =>
      compileFilter('stock', { operator: 'in', value: tooMany }),
    );
    expectValidationError(() =>
      compileFilter('stock', { operator: 'notIn', value: tooMany }),
    );
    expectValidationError(() =>
      compileFilter('stock', {
        operator: 'between',
        from: [1],
        to: 2,
      } as unknown as { operator: 'between'; from: number; to: number }),
    );
  });

  it('interprets date-only and naive datetimes in APP_TIME_ZONE and accepts offsets', () => {
    const previous = env.APP_TIME_ZONE;
    env.APP_TIME_ZONE = 'Asia/Jakarta';
    try {
      const dateOnly = compileFilter('created_at', {
        operator: 'equals',
        value: '2026-01-15',
      });
      expect(dateOnly.params).toEqual([
        '2026-01-14T17:00:00.000Z',
        '2026-01-15T17:00:00.000Z',
      ]);

      const naive = compileFilter('created_at', {
        operator: 'equals',
        value: '2026-01-15T10:30:00',
      });
      expect(naive.params).toEqual(['2026-01-15T03:30:00.000Z']);

      const offset = compileFilter('created_at', {
        operator: 'equals',
        value: '2026-01-15T10:30:00+0700',
      });
      expect(offset.params).toEqual(['2026-01-15T03:30:00.000Z']);

      const betweenDateOnly = compileFilter('created_at', {
        operator: 'between',
        from: '2026-01-15',
        to: '2026-01-16',
      });
      expect(betweenDateOnly.sql).toContain('< $2::timestamptz');
      expect(betweenDateOnly.params).toEqual([
        '2026-01-14T17:00:00.000Z',
        '2026-01-16T17:00:00.000Z',
      ]);
    } finally {
      env.APP_TIME_ZONE = previous;
    }
  });

  it('handles non-nullable date notEquals/exclusions and null-only date in lists', () => {
    const notEqualsDateOnly = compileFilter('created_at', {
      operator: 'notEquals',
      value: '2026-01-15',
    });
    expect(notEqualsDateOnly.sql).not.toContain('is null');
    expect(notEqualsDateOnly.sql).toContain('<');
    expect(notEqualsDateOnly.sql).toContain('>=');

    const notEqualsTimestamp = compileFilter('created_at', {
      operator: 'notEquals',
      value: '2026-01-15T10:00:00Z',
    });
    expect(notEqualsTimestamp.sql).toContain('<>');

    const inOnlyNull = compileFilter('created_at', {
      operator: 'in',
      value: [null],
    });
    expect(inOnlyNull.sql).toContain('is null');

    const notInOnlyNull = compileFilter('created_at', {
      operator: 'notIn',
      value: [null],
    });
    expect(notInOnlyNull.sql).toContain('is not null');

    const multipleBranches = compileFilter('created_at', {
      operator: 'notIn',
      value: ['2026-01-15', '2026-01-20T12:00:00Z'],
    });
    expect(multipleBranches.sql).toContain('not in');
    expect(multipleBranches.sql).toContain('or');
  });

  it('accepts string between and rejects boolean/string boundary edge cases', () => {
    const between = compileFilter('name', {
      operator: 'between',
      from: 'a',
      to: 'z',
    });
    expect(between.sql).toContain('>=');
    expect(between.sql).toContain('<=');
    expect(between.params).toEqual(['a', 'z']);

    expectValidationError(() =>
      compileFilter('name', { operator: 'between', from: null, to: 'z' }),
    );
    expectValidationError(() =>
      compileFilter('name', { operator: 'between', from: 'a', to: true }),
    );
  });
});
