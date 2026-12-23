import { createZodDto, type ZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { globalRegistry } from 'zod/v4/core';

export const PaginationMetaSchema = z
  .object({
    current_page: z
      .number()
      .int()
      .meta({ example: 1, description: 'Current page number.' }),
    last_page: z.number().int().meta({
      example: 10,
      description: 'Last page number (0 when there are no records).',
    }),
    per_page: z.number().int().meta({ example: 10 }),
    total: z.number().int().meta({ example: 100 }),
  })
  .meta({ id: 'PaginationMeta' });

export class PaginationMeta extends createZodDto(PaginationMetaSchema) {}

export const ErrorResponseSchema = z
  .object({
    success: z.literal(false).meta({ example: false }),
    message: z.string().meta({ example: 'Validation failed.' }),
    code: z
      .enum([
        'VALIDATION_ERROR',
        'UNAUTHENTICATED',
        'TOKEN_EXPIRED',
        'TOKEN_REVOKED',
        'FORBIDDEN',
        'CSRF_INVALID',
        'NOT_FOUND',
        'CONFLICT',
        'RATE_LIMITED',
        'PAYLOAD_TOO_LARGE',
        'INTERNAL_ERROR',
        'SERVICE_UNAVAILABLE',
      ])
      .meta({ example: 'VALIDATION_ERROR' }),
    errors: z
      .record(z.string(), z.array(z.string()))
      .optional()
      .meta({
        description: 'Validation error details per field.',
        example: { name: ['name must be a string'] },
      }),
    request_id: z
      .string()
      .meta({ example: '7f3a0d1e-2b3e-4c5d-9e6f-8a9b0c1d2e3f' }),
    timestamp: z.string().meta({ example: '2026-01-01T00:00:00.000Z' }),
  })
  .meta({ id: 'ErrorResponse' });

export class ErrorResponse extends createZodDto(ErrorResponseSchema) {}

export function envelopeSchema<T extends z.ZodType>(data: T, id?: string) {
  const schema = z.object({
    success: z.literal(true).meta({ example: true }),
    message: z.string().meta({ example: 'OK' }),
    data,
  });
  return id ? schema.meta({ id }) : schema;
}

export function paginatedEnvelopeSchema<T extends z.ZodType>(
  item: T,
  id?: string,
) {
  const schema = z.object({
    success: z.literal(true).meta({ example: true }),
    message: z.string().meta({ example: 'OK' }),
    data: z.array(item),
    meta: PaginationMetaSchema,
  });
  return id ? schema.meta({ id }) : schema;
}

function resolveEnvelopeId(
  schema: z.ZodType,
  paginated: boolean,
  explicitId?: string,
): string | undefined {
  if (explicitId) return explicitId;

  const itemId = globalRegistry.get(schema)?.id;
  if (!itemId) return undefined;

  const base = itemId.replace(/Result$/, '');
  return paginated ? `${base}ListEnvelope` : `${base}Envelope`;
}

const envelopeDtoCache = new Map<string, ZodDto>();
const unkeyedEnvelopeDtoCache = new WeakMap<z.ZodType, ZodDto>();

export function envelopeDtoFor(
  schema: z.ZodType,
  options: { paginated?: boolean; schemaName?: string } = {},
): ZodDto {
  const paginated = options.paginated ?? false;
  const envelopeId = resolveEnvelopeId(schema, paginated, options.schemaName);

  if (envelopeId) {
    const cached = envelopeDtoCache.get(envelopeId);
    if (cached) return cached;
  } else if (!paginated) {
    const cached = unkeyedEnvelopeDtoCache.get(schema);
    if (cached) return cached;
  }

  const wrapped = paginated
    ? paginatedEnvelopeSchema(schema, envelopeId)
    : envelopeSchema(schema, envelopeId);
  const dto = createZodDto(wrapped);

  if (envelopeId) {
    Object.defineProperty(dto, 'name', { value: envelopeId });
    envelopeDtoCache.set(envelopeId, dto);
  } else if (!paginated) {
    unkeyedEnvelopeDtoCache.set(schema, dto);
  }

  return dto;
}
