import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { queryInt, queryString } from '../zod/zod.helpers.js';

const MAX_PAGE = 1_000_000;

export const DataTableQuerySchema = z.object({
  page: queryInt(
    z.number().int().min(1).max(MAX_PAGE).default(1),
  ).meta({ description: 'Nomor halaman (mulai dari 1).' }),
  per_page: queryInt(
    z.literal([10, 20, 50, 100]).default(10),
  ).meta({
    type: 'integer',
    description: 'Jumlah baris per halaman.',
  }),
  search: queryString(z.string().trim().max(100).optional()).meta({
    description: 'Kata kunci pencarian teks bebas pada kolom searchable.',
  }),
  sort: queryString(z.string().trim().max(64).optional()).meta({
    description: 'Nama kolom pengurutan (harus ada di allowlist resource).',
  }),
  dir: queryString(z.enum(['asc', 'desc']).optional()).meta({
    description: 'Arah pengurutan.',
  }),
  filters: queryString(z.string().trim().max(8192).optional()).meta({
    description:
      'JSON array filter kolom: [{"id":"field","value":...}] (maksimal 8 KB).',
  }),
});

export class DataTableQueryDto extends createZodDto(DataTableQuerySchema) {}
