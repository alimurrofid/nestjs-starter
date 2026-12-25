import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { queryInt, queryString } from '../zod/zod.helpers.js';

const MAX_PAGE = 1_000_000;

export const DataTableQuerySchema = z.object({
  page: queryInt(z.number().int().min(1).max(MAX_PAGE).default(1)).meta({
    description: 'Page number (starting at 1).',
  }),
  per_page: queryInt(z.literal([10, 20, 50, 100]).default(10)).meta({
    type: 'integer',
    description: 'Number of rows per page.',
  }),
  search: queryString(z.string().trim().max(100).optional()).meta({
    description: 'Free-text search keyword across searchable columns.',
  }),
  sort: queryString(z.string().trim().max(64).optional()).meta({
    description: 'Sort column name (must be in the resource allowlist).',
  }),
  dir: queryString(z.enum(['asc', 'desc']).optional()).meta({
    description: 'Sort direction.',
  }),
  filters: queryString(z.string().trim().max(8192).optional()).meta({
    description:
      'JSON array of column filters, e.g. [{"id":"field","value":"text"}] or [{"id":"field","value":{"operator":"equals","value":"text"}}]. Supported operators: contains, startsWith, endsWith, equals, notEquals, in, notIn, blank, notBlank, between (from/to), gt, gte, lt, lte (max 8 KB).',
  }),
});

export class DataTableQueryDto extends createZodDto(DataTableQuerySchema) {}
