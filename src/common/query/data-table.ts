import {
  and,
  asc,
  desc,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';
import type { PgColumn, PgTable, SelectedFields } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { BusinessException } from '../errors/business.exception.js';
import { env } from '../../config/env.js';
import {
  startOfNextDayInTimeZone,
  zonedDateTimeToUtc,
} from '../utils/time-zone.js';
import type { Database } from '../../database/database.service.js';
import { DataTableQueryDto } from '../dto/data-table-query.dto.js';

export { DataTableQueryDto };

export type FilterColumnType =
  'string' | 'number' | 'integer' | 'bigint' | 'boolean' | 'date';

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

export type FilterOperator = (typeof FILTER_OPERATORS)[number];

type FilterScalar = string | number | boolean | null;

type FilterValue =
  | FilterScalar
  | FilterScalar[]
  | {
      operator: FilterOperator;
      value?: FilterScalar | FilterScalar[];
      from?: FilterScalar;
      to?: FilterScalar;
    };

export interface NormalizedFilterInput {
  id: string;
  operator: FilterOperator;
  value?: FilterScalar | FilterScalar[];
  from?: FilterScalar;
  to?: FilterScalar;
}

export interface FilterColumnSpec {
  expression: SQLWrapper;
  type: FilterColumnType;
  nullable?: boolean;
  custom?: (filter: NormalizedFilterInput) => SQL;
}

export interface SortColumnSpec {
  expression: SQLWrapper;
  nullable?: boolean;
}

export interface DataTableConfig {
  searchable: PgColumn[];
  sortable: Record<string, PgColumn | SortColumnSpec>;
  filterable: Record<string, PgColumn | FilterColumnSpec>;
  /** Custom SQL expressions or builders for filters that are not direct columns. */
  customFilters?: Record<
    string,
    SQL | FilterColumnSpec | ((filter: NormalizedFilterInput) => SQL)
  >;
  /** Custom SQL expressions for sorts that are not direct columns. */
  customSort?: Record<string, SQL | SortColumnSpec>;
  defaultSort: string;
  defaultDir?: 'asc' | 'desc';
  tieBreaker: PgColumn;
}

export interface DataTableResult<T> {
  rows: T[];
  total: number;
  page: number;
  perPage: number;
}

const INT4_MIN = -2_147_483_648;
const INT4_MAX = 2_147_483_647;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME_PARTS_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|([+-])(\d{2}):?(\d{2}))?)?$/;

const STRING_ONLY_OPERATORS = new Set<FilterOperator>([
  'contains',
  'startsWith',
  'endsWith',
]);
const NUMERIC_ALLOWED_OPERATORS = new Set<FilterOperator>([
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
]);
const BOOLEAN_ALLOWED_OPERATORS = new Set<FilterOperator>([
  'equals',
  'notEquals',
  'in',
  'notIn',
  'blank',
  'notBlank',
]);
const DATE_ALLOWED_OPERATORS = new Set<FilterOperator>([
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
]);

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

const COMPARISON_OPERATORS = new Set<FilterOperator>([
  'gt',
  'gte',
  'lt',
  'lte',
]);

const filterScalarSchema = z.union([
  z.string().max(500),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

const filterListSchema = z.array(filterScalarSchema).min(1).max(100);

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
          message: `Operator ${value.operator} does not accept a value.`,
        });
      }
      if (value.from !== undefined || value.to !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [value.from !== undefined ? 'from' : 'to'],
          message: `Operator ${value.operator} does not accept from/to.`,
        });
      }
      return;
    }

    if (value.operator === 'between') {
      if (value.from === undefined || value.to === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['from'],
          message: 'Operator between requires both from and to.',
        });
        return;
      }
      if (Array.isArray(value.from) || Array.isArray(value.to)) {
        ctx.addIssue({
          code: 'custom',
          path: ['from'],
          message: 'Operator between only accepts scalar from/to values.',
        });
      }
      if (
        value.from === null ||
        value.to === null ||
        typeof value.from === 'boolean' ||
        typeof value.to === 'boolean'
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['from'],
          message:
            'Operator between requires numeric, date, or string from and to values.',
        });
      }
      if (value.value !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['value'],
          message: 'Operator between uses from/to instead of value.',
        });
      }
      return;
    }

    if (value.operator === 'in' || value.operator === 'notIn') {
      if (!Array.isArray(value.value)) {
        ctx.addIssue({
          code: 'custom',
          path: ['value'],
          message: `Operator ${value.operator} requires an array value.`,
        });
      }
      return;
    }

    if (
      STRING_ONLY_OPERATORS.has(value.operator) &&
      typeof value.value !== 'string'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: `Operator ${value.operator} requires a string value.`,
      });
      return;
    }

    if (
      VALUE_REQUIRED_OPERATORS.has(value.operator) &&
      value.value === undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: `Operator ${value.operator} requires a value.`,
      });
      return;
    }

    if (Array.isArray(value.value)) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: `Operator ${value.operator} requires a scalar value.`,
      });
      return;
    }

    if (
      COMPARISON_OPERATORS.has(value.operator) &&
      (value.value === null || typeof value.value === 'boolean')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: `Operator ${value.operator} requires a numeric or string value.`,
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
  return BusinessException.validation(field, message);
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function inferColumnType(column: PgColumn): FilterColumnType {
  if (column.columnType === 'PgNumeric') return 'number';
  if (column.columnType === 'PgInteger') return 'integer';
  if (column.columnType === 'PgBigInt53') return 'bigint';
  if (column.dataType === 'boolean') return 'boolean';
  if (column.dataType === 'date') return 'date';
  if (column.dataType === 'number') return 'number';
  return 'string';
}

function isFilterColumnSpec(value: unknown): value is FilterColumnSpec {
  return (
    typeof value === 'object' &&
    value !== null &&
    'expression' in value &&
    'type' in value
  );
}

function resolveFilterSpec(
  id: string,
  config: DataTableConfig,
): FilterColumnSpec {
  if (Object.hasOwn(config.customFilters ?? {}, id)) {
    const custom = config.customFilters![id]!;
    if (typeof custom === 'function') {
      return {
        expression: sql`true`,
        type: 'string',
        nullable: true,
        custom,
      };
    }
    if (isFilterColumnSpec(custom)) {
      return custom;
    }
    return {
      expression: custom,
      type: 'string',
      nullable: true,
    };
  }

  const entry = config.filterable[id]!;
  if (isFilterColumnSpec(entry)) {
    return entry;
  }
  return {
    expression: entry,
    type: inferColumnType(entry),
    nullable: !entry.notNull,
  };
}

function isSortColumnSpec(value: unknown): value is SortColumnSpec {
  return typeof value === 'object' && value !== null && 'expression' in value;
}

function resolveSortSpec(
  sortKey: string,
  config: DataTableConfig,
): SortColumnSpec {
  if (Object.hasOwn(config.customSort ?? {}, sortKey)) {
    const entry = config.customSort![sortKey]!;
    return isSortColumnSpec(entry)
      ? entry
      : { expression: entry, nullable: false };
  }

  const entry = config.sortable[sortKey]!;
  return isSortColumnSpec(entry)
    ? entry
    : { expression: entry, nullable: !entry.notNull };
}

function normalizeFilterValue(
  id: string,
  rawValue: FilterValue,
  type: FilterColumnType,
): NormalizedFilterInput {
  if (
    rawValue !== null &&
    typeof rawValue === 'object' &&
    !Array.isArray(rawValue)
  ) {
    return {
      id,
      operator: rawValue.operator,
      value: rawValue.value,
      from: rawValue.from,
      to: rawValue.to,
    };
  }
  if (Array.isArray(rawValue)) {
    return { id, operator: 'in', value: rawValue };
  }
  if (rawValue === null) {
    return { id, operator: 'blank' };
  }
  if (typeof rawValue === 'string') {
    return {
      id,
      operator: type === 'string' ? 'contains' : 'equals',
      value: rawValue,
    };
  }
  return { id, operator: 'equals', value: rawValue };
}

function coerceNumber(
  raw: FilterScalar,
  type: 'number' | 'integer' | 'bigint',
  id: string,
): number {
  if (typeof raw === 'boolean' || raw === null) {
    throw invalid(`Filter "${id}" requires a numeric value.`);
  }
  const num =
    typeof raw === 'number'
      ? raw
      : raw.trim() === ''
        ? Number.NaN
        : Number(raw.trim());
  if (!Number.isFinite(num)) {
    throw invalid(`Filter "${id}" requires a valid numeric value.`);
  }
  if (type === 'integer') {
    if (!Number.isInteger(num) || num < INT4_MIN || num > INT4_MAX) {
      throw invalid(`Filter "${id}" requires a valid 32-bit integer.`);
    }
  } else if (type === 'bigint') {
    if (!Number.isSafeInteger(num)) {
      throw invalid(`Filter "${id}" requires a valid integer.`);
    }
  }
  return num;
}

function expectScalar(
  value: FilterScalar | FilterScalar[] | undefined,
  id: string,
): FilterScalar {
  if (Array.isArray(value) || value === undefined) {
    throw invalid(`Filter "${id}" requires a single value.`);
  }
  return value;
}

function coerceBoolean(raw: FilterScalar, id: string): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  throw invalid(`Filter "${id}" requires a boolean value (true/false).`);
}

function parseDateValue(
  raw: FilterScalar,
  id: string,
): { date: Date; isDateOnly: boolean; nextDay: Date } {
  if (typeof raw !== 'string') {
    throw invalid(`Filter "${id}" requires an ISO date string.`);
  }
  const trimmed = raw.trim();
  const match = ISO_DATETIME_PARTS_RE.exec(trimmed);
  if (!match) {
    throw invalid(`Filter "${id}" has an invalid date format.`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    throw invalid(`Filter "${id}" has an invalid date.`);
  }

  const isDateOnly = DATE_ONLY_RE.test(trimmed);
  const timeZone = env.APP_TIME_ZONE;
  if (isDateOnly) {
    const date = zonedDateTimeToUtc(
      { year, month, day, hour: 0, minute: 0, second: 0 },
      timeZone,
    );
    const nextDay = startOfNextDayInTimeZone(year, month, day, timeZone);
    return { date, isDateOnly, nextDay };
  }

  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (hour > 23 || minute > 59 || second > 59) {
    throw invalid(`Filter "${id}" has an invalid date.`);
  }
  const timezoneToken = match[8];
  const offsetSign = match[9];
  const offsetHours = match[10];
  const offsetMinutes = match[11];
  if (offsetHours !== undefined && offsetMinutes !== undefined) {
    if (Number(offsetHours) > 23 || Number(offsetMinutes) > 59) {
      throw invalid(`Filter "${id}" has an invalid date.`);
    }
  }
  if (!timezoneToken) {
    // Treat naive datetimes explicitly in APP_TIME_ZONE (default UTC) rather than host local time.
    const millisecond = match[7]
      ? Number(match[7].slice(0, 3).padEnd(3, '0'))
      : 0;
    const parsed = zonedDateTimeToUtc(
      { year, month, day, hour, minute, second, millisecond },
      timeZone,
    );
    return {
      date: parsed,
      isDateOnly,
      nextDay: new Date(parsed.getTime() + 24 * 60 * 60 * 1000),
    };
  }
  const timeBase = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}${match[6] !== undefined ? `:${match[6]}` : ''}${match[7] !== undefined ? `.${match[7]}` : ''}`;
  const normalized =
    offsetSign && offsetHours && offsetMinutes
      ? `${timeBase}${offsetSign}${offsetHours}:${offsetMinutes}`
      : `${timeBase}Z`;

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw invalid(`Filter "${id}" has an invalid date.`);
  }
  const nextDay = new Date(parsed.getTime() + 24 * 60 * 60 * 1000);
  return { date: parsed, isDateOnly, nextDay };
}

function validateAndCoerceFilter(
  filter: NormalizedFilterInput,
  spec: FilterColumnSpec,
): NormalizedFilterInput {
  const { id, operator } = filter;
  const { type } = spec;

  if (operator === 'blank' || operator === 'notBlank') {
    return filter;
  }

  if (type === 'boolean') {
    if (!BOOLEAN_ALLOWED_OPERATORS.has(operator)) {
      throw invalid(
        `Operator "${operator}" is not supported for boolean column "${id}".`,
      );
    }
    if (operator === 'in' || operator === 'notIn') {
      const list = Array.isArray(filter.value) ? filter.value : [];
      return {
        ...filter,
        value: list.map((item) =>
          item === null ? null : coerceBoolean(item, id),
        ),
      };
    }
    if (filter.value === null) return filter;
    return {
      ...filter,
      value: coerceBoolean(expectScalar(filter.value, id), id),
    };
  }

  if (type === 'number' || type === 'integer' || type === 'bigint') {
    if (!NUMERIC_ALLOWED_OPERATORS.has(operator)) {
      throw invalid(
        `Operator "${operator}" is not supported for numeric column "${id}".`,
      );
    }
    if (operator === 'between') {
      const from = coerceNumber(filter.from ?? null, type, id);
      const to = coerceNumber(filter.to ?? null, type, id);
      if (from > to) {
        throw invalid(
          `Filter "${id}" requires from to be less than or equal to to.`,
        );
      }
      return {
        ...filter,
        from,
        to,
      };
    }
    if (operator === 'in' || operator === 'notIn') {
      const list = Array.isArray(filter.value) ? filter.value : [];
      return {
        ...filter,
        value: list.map((item) =>
          item === null ? null : coerceNumber(item, type, id),
        ),
      };
    }
    if (filter.value === null) return filter;
    return {
      ...filter,
      value: coerceNumber(expectScalar(filter.value, id), type, id),
    };
  }

  if (type === 'date') {
    if (!DATE_ALLOWED_OPERATORS.has(operator)) {
      throw invalid(
        `Operator "${operator}" is not supported for date column "${id}".`,
      );
    }
    if (operator === 'between') {
      const start = parseDateValue(filter.from ?? null, id);
      const end = parseDateValue(filter.to ?? null, id);
      if (start.date.getTime() > end.date.getTime()) {
        throw invalid(
          `Filter "${id}" requires from to be less than or equal to to.`,
        );
      }
      return filter;
    }
    if (operator === 'in' || operator === 'notIn') {
      const list = Array.isArray(filter.value) ? filter.value : [];
      for (const item of list) {
        if (item !== null) parseDateValue(item, id);
      }
      return filter;
    }
    if (filter.value !== null && filter.value !== undefined) {
      parseDateValue(expectScalar(filter.value, id), id);
    }
    return filter;
  }

  if (type === 'string') {
    if (operator === 'between') {
      if (
        typeof filter.from === 'boolean' ||
        filter.from === null ||
        typeof filter.to === 'boolean' ||
        filter.to === null
      ) {
        throw invalid(
          `Filter "${id}" requires string or numeric from and to values.`,
        );
      }
      return { ...filter, from: String(filter.from), to: String(filter.to) };
    }
    if (operator === 'in' || operator === 'notIn') {
      const list = Array.isArray(filter.value) ? filter.value : [];
      return {
        ...filter,
        value: list.map((item) => {
          if (item === null) return null;
          if (typeof item === 'boolean') {
            throw invalid(`Filter "${id}" does not accept boolean values.`);
          }
          return String(item);
        }),
      };
    }
    if (filter.value === null || filter.value === undefined) {
      return filter;
    }
    if (typeof filter.value === 'boolean') {
      throw invalid(`Filter "${id}" does not accept boolean values.`);
    }
    return { ...filter, value: String(filter.value) };
  }

  return filter;
}

function buildDateCondition(
  column: SQLWrapper,
  filter: NormalizedFilterInput,
  nullable: boolean,
): SQL {
  const { id, operator, value, from, to } = filter;
  if (operator === 'equals') {
    if (value === null) return sql`${column} is null`;
    const parsed = parseDateValue(expectScalar(value, id), id);
    if (parsed.isDateOnly) {
      return sql`(${column} >= ${parsed.date.toISOString()}::timestamptz and ${column} < ${parsed.nextDay.toISOString()}::timestamptz)`;
    }
    return sql`${column} = ${parsed.date.toISOString()}::timestamptz`;
  }
  if (operator === 'notEquals') {
    if (value === null) return sql`${column} is not null`;
    const parsed = parseDateValue(expectScalar(value, id), id);
    if (parsed.isDateOnly) {
      const outside = sql`(${column} < ${parsed.date.toISOString()}::timestamptz or ${column} >= ${parsed.nextDay.toISOString()}::timestamptz)`;
      return nullable ? or(sql`${column} is null`, outside)! : outside;
    }
    return nullable
      ? sql`${column} is distinct from ${parsed.date.toISOString()}::timestamptz`
      : sql`${column} <> ${parsed.date.toISOString()}::timestamptz`;
  }
  if (operator === 'between') {
    const start = parseDateValue(from ?? null, id);
    const end = parseDateValue(to ?? null, id);
    const upper = end.isDateOnly
      ? sql`${column} < ${end.nextDay.toISOString()}::timestamptz`
      : sql`${column} <= ${end.date.toISOString()}::timestamptz`;
    return sql`(${column} >= ${start.date.toISOString()}::timestamptz and ${upper})`;
  }
  if (operator === 'gt') {
    const parsed = parseDateValue(expectScalar(value, id), id);
    return parsed.isDateOnly
      ? sql`${column} >= ${parsed.nextDay.toISOString()}::timestamptz`
      : sql`${column} > ${parsed.date.toISOString()}::timestamptz`;
  }
  if (operator === 'gte') {
    const parsed = parseDateValue(expectScalar(value, id), id);
    return sql`${column} >= ${parsed.date.toISOString()}::timestamptz`;
  }
  if (operator === 'lt') {
    const parsed = parseDateValue(expectScalar(value, id), id);
    return sql`${column} < ${parsed.date.toISOString()}::timestamptz`;
  }
  if (operator === 'lte') {
    const parsed = parseDateValue(expectScalar(value, id), id);
    return parsed.isDateOnly
      ? sql`${column} < ${parsed.nextDay.toISOString()}::timestamptz`
      : sql`${column} <= ${parsed.date.toISOString()}::timestamptz`;
  }

  // in / notIn
  const list = Array.isArray(value) ? value : [];
  const hasNull = list.some((item) => item === null);
  const parsedItems = list
    .filter((item): item is string | number | boolean => item !== null)
    .map((item) => parseDateValue(item, id));
  const exactTimestamps = parsedItems
    .filter((item) => !item.isDateOnly)
    .map((item) => item.date.toISOString());
  const dateOnlyRanges = parsedItems.filter((item) => item.isDateOnly);

  if (operator === 'in') {
    const branches: SQL[] = [];
    if (hasNull) {
      branches.push(sql`${column} is null`);
    }
    if (exactTimestamps.length > 0) {
      const joined = sql.join(
        exactTimestamps.map((iso) => sql`${iso}::timestamptz`),
        sql`, `,
      );
      branches.push(sql`${column} in (${joined})`);
    }
    for (const range of dateOnlyRanges) {
      branches.push(
        sql`(${column} >= ${range.date.toISOString()}::timestamptz and ${column} < ${range.nextDay.toISOString()}::timestamptz)`,
      );
    }
    if (branches.length === 0) return sql`${column} is null`;
    return branches.length === 1 ? branches[0]! : or(...branches)!;
  }

  const exclusions: SQL[] = [];
  if (exactTimestamps.length > 0) {
    const joined = sql.join(
      exactTimestamps.map((iso) => sql`${iso}::timestamptz`),
      sql`, `,
    );
    exclusions.push(sql`${column} not in (${joined})`);
  }
  for (const range of dateOnlyRanges) {
    exclusions.push(
      sql`(${column} < ${range.date.toISOString()}::timestamptz or ${column} >= ${range.nextDay.toISOString()}::timestamptz)`,
    );
  }
  if (exclusions.length === 0) return sql`${column} is not null`;
  const notInClause =
    exclusions.length === 1 ? exclusions[0]! : and(...exclusions)!;
  if (hasNull) {
    return and(sql`${column} is not null`, notInClause)!;
  }
  return nullable ? or(sql`${column} is null`, notInClause)! : notInClause;
}

function buildFilterCondition(
  spec: FilterColumnSpec,
  filter: NormalizedFilterInput,
): SQL {
  if (spec.custom) {
    return spec.custom(filter);
  }

  const column = spec.expression;
  const nullable = spec.nullable ?? false;
  const { operator, value, from, to } = filter;

  if (operator === 'blank') {
    return spec.type === 'string'
      ? sql`(${column} is null or ${column}::text = '')`
      : sql`${column} is null`;
  }
  if (operator === 'notBlank') {
    return spec.type === 'string'
      ? sql`(${column} is not null and ${column}::text <> '')`
      : sql`${column} is not null`;
  }

  if (spec.type === 'date') {
    return buildDateCondition(column, filter, nullable);
  }

  switch (operator) {
    case 'contains':
      return sql`${column}::text ilike ${`%${escapeLike(String(value ?? ''))}%`} escape '\\'`;
    case 'startsWith':
      return sql`${column}::text ilike ${`${escapeLike(String(value ?? ''))}%`} escape '\\'`;
    case 'endsWith':
      return sql`${column}::text ilike ${`%${escapeLike(String(value ?? ''))}`} escape '\\'`;
    case 'equals':
      if (value === null) {
        return sql`${column} is null`;
      }
      return sql`${column} = ${value as FilterScalar}`;
    case 'notEquals':
      if (value === null) {
        return sql`${column} is not null`;
      }
      return nullable
        ? sql`${column} is distinct from ${value as FilterScalar}`
        : sql`${column} <> ${value as FilterScalar}`;
    case 'in': {
      const values = Array.isArray(value)
        ? value
        : value === undefined
          ? []
          : [value];
      if (values.length === 0 || values.length > 100) {
        throw invalid('Operator in requires 1–100 values.');
      }
      const hasNull = values.some((item) => item === null);
      const nonNull = values.filter(
        (item): item is string | number | boolean => item !== null,
      );
      if (nonNull.length === 0) {
        return sql`${column} is null`;
      }
      const list = sql.join(
        nonNull.map((item) => sql`${item}`),
        sql`, `,
      );
      const inExpr = sql`${column} in (${list})`;
      return hasNull ? or(sql`${column} is null`, inExpr)! : inExpr;
    }
    case 'notIn': {
      const values = Array.isArray(value)
        ? value
        : value === undefined
          ? []
          : [value];
      if (values.length === 0 || values.length > 100) {
        throw invalid('Operator notIn requires 1–100 values.');
      }
      const hasNull = values.some((item) => item === null);
      const nonNull = values.filter(
        (item): item is string | number | boolean => item !== null,
      );
      if (nonNull.length === 0) {
        return sql`${column} is not null`;
      }
      const list = sql.join(
        nonNull.map((item) => sql`${item}`),
        sql`, `,
      );
      const notInExpr = sql`${column} not in (${list})`;
      if (hasNull) {
        return and(sql`${column} is not null`, notInExpr)!;
      }
      return nullable ? or(sql`${column} is null`, notInExpr)! : notInExpr;
    }
    case 'between':
      if (from === undefined || to === undefined) {
        throw invalid('Operator between requires both from and to.');
      }
      return sql`(${column} >= ${from} and ${column} <= ${to})`;
    case 'gt':
      return sql`${column} > ${value as FilterScalar}`;
    case 'gte':
      return sql`${column} >= ${value as FilterScalar}`;
    case 'lt':
      return sql`${column} < ${value as FilterScalar}`;
    case 'lte':
      return sql`${column} <= ${value as FilterScalar}`;
  }
}

function parseFilters(
  raw: string | undefined,
  config: DataTableConfig,
): { spec: FilterColumnSpec; filter: NormalizedFilterInput }[] {
  if (!raw?.trim()) {
    return [];
  }
  if (Buffer.byteLength(raw, 'utf8') > 8192) {
    throw invalid('Filters must not exceed 8 KB.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    throw invalid('filters must be valid JSON.');
  }

  const parsed = filtersSchema.safeParse(parsedJson);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join('.') || 'filters';
    throw invalid(`Invalid filter format at "${path}".`);
  }

  return parsed.data.map((entry) => {
    const allowed =
      Object.hasOwn(config.filterable, entry.id) ||
      Object.hasOwn(config.customFilters ?? {}, entry.id);
    if (!allowed) {
      throw invalid(`Filter "${entry.id}" is not allowed.`);
    }
    const spec = resolveFilterSpec(entry.id, config);
    const normalized = normalizeFilterValue(
      entry.id,
      entry.value as FilterValue,
      spec.type,
    );
    const validated = validateAndCoerceFilter(normalized, spec);
    return { spec, filter: validated };
  });
}

export function buildDataTableWhere(
  query: DataTableQueryDto,
  config: DataTableConfig,
): SQL | undefined {
  const conditions: (SQL | undefined)[] = [];

  if (query.search?.trim() && config.searchable.length > 0) {
    const pattern = `%${escapeLike(query.search.trim())}%`;
    conditions.push(
      or(
        ...config.searchable.map(
          (column) => sql`${column}::text ilike ${pattern} escape '\\'`,
        ),
      ),
    );
  }

  for (const { spec, filter } of parseFilters(query.filters, config)) {
    conditions.push(buildFilterCondition(spec, filter));
  }

  const present = conditions.filter((condition): condition is SQL =>
    Boolean(condition),
  );
  return present.length ? and(...present) : undefined;
}

export function buildDataTableOrder(
  query: DataTableQueryDto,
  config: DataTableConfig,
): SQL[] {
  const rawSort = query.sort?.trim();
  const sortKey = rawSort || config.defaultSort;
  const hasCustomSort = Object.hasOwn(config.customSort ?? {}, sortKey);
  if (!hasCustomSort && !Object.hasOwn(config.sortable, sortKey)) {
    throw invalid(`Sort "${sortKey}" is not allowed.`, 'sort');
  }
  const spec = resolveSortSpec(sortKey, config);
  const direction = query.dir ?? config.defaultDir ?? 'asc';
  const primary = spec.nullable
    ? direction === 'desc'
      ? sql`${spec.expression} desc nulls last`
      : sql`${spec.expression} asc nulls last`
    : direction === 'desc'
      ? desc(spec.expression)
      : asc(spec.expression);

  return [
    primary,
    direction === 'desc' ? desc(config.tieBreaker) : asc(config.tieBreaker),
  ];
}

export async function runDataTable<T>(options: {
  db: Database;
  table: PgTable;
  query: DataTableQueryDto;
  config: DataTableConfig;
  columns?: SelectedFields;
}): Promise<DataTableResult<T>> {
  const { db, table, query, config, columns } = options;
  const where = buildDataTableWhere(query, config);
  const orderBy = buildDataTableOrder(query, config);
  const page = query.page ?? 1;
  const perPage = query.per_page ?? 10;
  const offset = (page - 1) * perPage;

  const base = columns
    ? db.select(columns).from(table)
    : db.select().from(table);
  const filtered = where ? base.where(where) : base;
  const rowsPromise = filtered
    .orderBy(...orderBy)
    .limit(perPage)
    .offset(offset);

  const countBase = db
    .select({ count: sql<number>`count(*)::int` })
    .from(table);
  const countFiltered = where ? countBase.where(where) : countBase;

  const [rows, countRows] = await Promise.all([rowsPromise, countFiltered]);
  const [{ count = 0 } = { count: 0 }] = countRows;

  return { rows: rows as T[], total: Number(count), page, perPage };
}
