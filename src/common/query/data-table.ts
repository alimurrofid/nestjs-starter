import {
  and,
  asc,
  desc,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { z } from 'zod';
import { BusinessException } from '../errors/business.exception.js';
import type { Database } from '../../database/database.service.js';

export class DataTableQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsIn([10, 20, 50, 100])
  per_page: number = 10;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsString()
  sort?: string;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  dir?: 'asc' | 'desc';

  @IsOptional()
  @IsString()
  @MaxLength(8192)
  filters?: string;
}

export interface DataTableConfig {
  searchable: PgColumn[];
  sortable: Record<string, PgColumn>;
  filterable: Record<string, PgColumn>;
  /** Custom SQL expressions for filters that are not direct columns (for example joined relations). */
  customFilters?: Record<string, SQL>;
  /** Custom SQL expressions for sorts that are not direct columns (for example joined aggregates). */
  customSort?: Record<string, SQL>;
  defaultSort: string;
  defaultDir?: 'asc' | 'desc';
  tieBreaker: PgColumn;
}

type FilterScalar = string | number | boolean | null;

export const FILTER_OPERATORS = [
  'contains',
  'startsWith',
  'endsWith',
  'equals',
  'notEquals',
  'in',
  'notIn',
  'blank',
  'notBlank',
  'between',
  'gt',
  'gte',
  'lt',
  'lte',
] as const;

type FilterOperator = (typeof FILTER_OPERATORS)[number];

type FilterValue =
  | FilterScalar
  | FilterScalar[]
  | {
      operator: FilterOperator;
      value?: FilterScalar | FilterScalar[];
      from?: FilterScalar;
      to?: FilterScalar;
    };

interface Filter {
  id: string;
  value: FilterValue;
}

export interface DataTableResult<T> {
  rows: T[];
  total: number;
  page: number;
  perPage: number;
}

const filterScalarSchema = z.union([
  z.string().max(500),
  z.number(),
  z.boolean(),
  z.null(),
]);

const filterListSchema = z.array(filterScalarSchema).min(1).max(100);

const VALUE_REQUIRED_OPERATORS = new Set<FilterOperator>([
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
]);

const filterObjectSchema = z
  .object({
    operator: z.enum(FILTER_OPERATORS),
    value: z.union([filterScalarSchema, filterListSchema]).optional(),
    from: filterScalarSchema.optional(),
    to: filterScalarSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.operator === 'blank' || value.operator === 'notBlank') {
      if (value.value !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['value'],
          message: `Operator ${value.operator} tidak menerima value.`,
        });
      }
      return;
    }

    if (value.operator === 'between') {
      if (value.from === undefined || value.to === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['from'],
          message: 'Operator between membutuhkan from dan to.',
        });
      }
      if (Array.isArray(value.from) || Array.isArray(value.to)) {
        ctx.addIssue({
          code: 'custom',
          path: ['from'],
          message: 'Operator between hanya menerima scalar from/to.',
        });
      }
      if (value.value !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['value'],
          message: 'Operator between memakai from/to, bukan value.',
        });
      }
      return;
    }

    if (value.operator === 'in' || value.operator === 'notIn') {
      if (!Array.isArray(value.value)) {
        ctx.addIssue({
          code: 'custom',
          path: ['value'],
          message: `Operator ${value.operator} membutuhkan array value.`,
        });
      }
      return;
    }

    const stringOperators = new Set<FilterOperator>(['contains', 'startsWith', 'endsWith']);
    if (stringOperators.has(value.operator) && typeof value.value !== 'string') {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: `Operator ${value.operator} membutuhkan value string.`,
      });
      return;
    }

    if (VALUE_REQUIRED_OPERATORS.has(value.operator) && value.value === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: `Operator ${value.operator} membutuhkan value.`,
      });
      return;
    }

    if (Array.isArray(value.value)) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: `Operator ${value.operator} membutuhkan value scalar.`,
      });
      return;
    }

    const comparisonOperators = new Set<FilterOperator>(['gt', 'gte', 'lt', 'lte']);
    if (comparisonOperators.has(value.operator) && (value.value === null || typeof value.value === 'boolean')) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: `Operator ${value.operator} membutuhkan value numerik atau string.`,
      });
    }
  });

const filterValueSchema = z.union([
  filterScalarSchema,
  filterListSchema,
  filterObjectSchema,
]);

const filtersSchema = z
  .array(
    z
      .object({
        id: z.string().min(1).max(64),
        value: filterValueSchema,
      })
      .strict(),
  )
  .max(50);

function invalid(message: string, field = 'filters'): BusinessException {
  return new BusinessException({
    status: 422,
    code: 'VALIDATION_ERROR',
    message: 'Validasi gagal.',
    errors: { [field]: [message] },
  });
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function parseFilters(raw: string | undefined, config: DataTableConfig): Filter[] {
  if (!raw) {
    return [];
  }
  if (Buffer.byteLength(raw, 'utf8') > 8192) {
    throw invalid('Filter maksimal 8 KB.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    throw invalid('Format filters harus JSON yang valid.');
  }

  const parsed = filtersSchema.safeParse(parsedJson);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join('.') || 'filters';
    throw invalid(`Format filter tidak valid pada "${path}".`);
  }

  return parsed.data.map((filter) => {
    const allowed =
      Object.hasOwn(config.filterable, filter.id) ||
      Object.hasOwn(config.customFilters ?? {}, filter.id);
    if (!allowed) {
      throw invalid(`Filter "${filter.id}" tidak diizinkan.`);
    }
    return { id: filter.id, value: filter.value as FilterValue };
  });
}

function buildFilterCondition(column: SQLWrapper, value: FilterValue): SQL {
  let operator: FilterOperator;
  let scalar: FilterScalar | FilterScalar[] | undefined;
  let from: FilterScalar | undefined;
  let to: FilterScalar | undefined;

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    operator = value.operator;
    scalar = value.value;
    from = value.from;
    to = value.to;
  } else if (Array.isArray(value)) {
    operator = 'in';
    scalar = value;
  } else if (value === null) {
    operator = 'blank';
  } else if (typeof value === 'string') {
    operator = 'contains';
    scalar = value;
  } else {
    operator = 'equals';
    scalar = value;
  }

  switch (operator) {
    case 'contains':
      return sql`${column}::text ilike ${`%${escapeLike(String(scalar ?? ''))}%`} escape '\\'`;
    case 'startsWith':
      return sql`${column}::text ilike ${`${escapeLike(String(scalar ?? ''))}%`} escape '\\'`;
    case 'endsWith':
      return sql`${column}::text ilike ${`%${escapeLike(String(scalar ?? ''))}`} escape '\\'`;
    case 'equals':
      if (scalar === null) {
        return sql`${column} is null`;
      }
      return sql`${column} = ${scalar as FilterScalar}`;
    case 'notEquals':
      if (scalar === null) {
        return sql`${column} is not null`;
      }
      return sql`${column} <> ${scalar as FilterScalar}`;
    case 'in': {
      const values = Array.isArray(scalar) ? scalar : scalar === undefined ? [] : [scalar];
      if (values.length === 0 || values.length > 100) {
        throw invalid('Operator in membutuhkan 1–100 nilai.');
      }
      const list = sql.join(
        values.map((item) => sql`${item}`),
        sql`, `,
      );
      return sql`${column} in (${list})`;
    }
    case 'notIn': {
      const values = Array.isArray(scalar) ? scalar : scalar === undefined ? [] : [scalar];
      if (values.length === 0 || values.length > 100) {
        throw invalid('Operator notIn membutuhkan 1–100 nilai.');
      }
      const list = sql.join(
        values.map((item) => sql`${item}`),
        sql`, `,
      );
      return sql`${column} not in (${list})`;
    }
    case 'blank':
      return sql`(${column} is null or ${column}::text = '')`;
    case 'notBlank':
      return sql`(${column} is not null and ${column}::text <> '')`;
    case 'between':
      if (from === undefined || to === undefined) {
        throw invalid('Operator between membutuhkan from dan to.');
      }
      return sql`(${column} >= ${from} and ${column} <= ${to})`;
    case 'gt':
      return sql`${column} > ${scalar as FilterScalar}`;
    case 'gte':
      return sql`${column} >= ${scalar as FilterScalar}`;
    case 'lt':
      return sql`${column} < ${scalar as FilterScalar}`;
    case 'lte':
      return sql`${column} <= ${scalar as FilterScalar}`;
  }
}

export function buildDataTableWhere(
  query: DataTableQueryDto,
  config: DataTableConfig,
): SQL | undefined {
  const conditions: (SQL | undefined)[] = [];

  if (query.search?.trim()) {
    const pattern = `%${escapeLike(query.search.trim())}%`;
    conditions.push(
      or(
        ...config.searchable.map(
          (column) => sql`${column}::text ilike ${pattern} escape '\\'`,
        ),
      ),
    );
  }

  for (const filter of parseFilters(query.filters, config)) {
    const expression =
      config.customFilters?.[filter.id] ?? config.filterable[filter.id];
    conditions.push(buildFilterCondition(expression, filter.value));
  }

  const present = conditions.filter((condition): condition is SQL => Boolean(condition));
  return present.length ? and(...present) : undefined;
}

export function buildDataTableOrder(
  query: DataTableQueryDto,
  config: DataTableConfig,
): SQL[] {
  const sortKey = query.sort ?? config.defaultSort;
  const hasCustomSort = Object.hasOwn(config.customSort ?? {}, sortKey);
  if (!hasCustomSort && !Object.hasOwn(config.sortable, sortKey)) {
    throw invalid(`Sort "${sortKey}" tidak diizinkan.`, 'sort');
  }
  const expression: SQLWrapper = hasCustomSort
    ? config.customSort![sortKey]!
    : config.sortable[sortKey];
  const direction = query.dir ?? config.defaultDir ?? 'asc';
  return [
    direction === 'desc' ? desc(expression) : asc(expression),
    direction === 'desc' ? desc(config.tieBreaker) : asc(config.tieBreaker),
  ];
}

export async function runDataTable<T>(options: {
  db: Database;
  table: PgTable;
  query: DataTableQueryDto;
  config: DataTableConfig;
}): Promise<DataTableResult<T>> {
  const { db, table, query, config } = options;
  const where = buildDataTableWhere(query, config);
  const orderBy = buildDataTableOrder(query, config);
  const page = query.page ?? 1;
  const perPage = query.per_page ?? 10;
  const offset = (page - 1) * perPage;

  const base = db.select().from(table);
  const filtered = where ? base.where(where) : base;
  const rows = (await filtered.orderBy(...orderBy).limit(perPage).offset(offset)) as T[];

  const countBase = db
    .select({ count: sql<number>`count(*)::int` })
    .from(table);
  const countFiltered = where ? countBase.where(where) : countBase;
  const [{ count = 0 } = { count: 0 }] = await countFiltered;

  return { rows, total: Number(count), page, perPage };
}
