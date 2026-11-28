import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiExtraModels, ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { z } from 'zod';
import { envelopeDtoFor } from './openapi.models.js';

export const API_ENDPOINT_AUTH_KEY = 'apiEndpointAuth';
export type EndpointAuthMode = 'public' | 'csrf' | 'refresh' | 'access';

export interface ApiEndpointOptions {
  id?: string;
  summary: string;
  description?: string;
  status?: 200 | 201 | 204;
  response?: z.ZodType;
  paginated?: z.ZodType;
  schemaName?: string;
  errors?: Array<404 | 409 | '404' | '409'>;
  auth?: EndpointAuthMode;
}

/**
 * Declares OpenAPI metadata (`summary`, `operationId` override, Zod response
 * envelope, auth mode override, and operation-specific error codes).
 */
export function ApiEndpoint(options: ApiEndpointOptions): MethodDecorator {
  const status = options.status ?? 200;
  const decorators: MethodDecorator[] = [
    ApiOperation({
      summary: options.summary,
      ...(options.id ? { operationId: options.id } : {}),
    }),
  ];

  if (options.auth) {
    decorators.push(SetMetadata(API_ENDPOINT_AUTH_KEY, options.auth));
  }

  const responseZodSchema = options.paginated ?? options.response;
  if (status === 204 || !responseZodSchema) {
    decorators.push(
      ApiResponse({
        status,
        description: options.description ?? '',
      }),
    );
  } else {
    const envelopeDto = envelopeDtoFor(responseZodSchema, {
      paginated: Boolean(options.paginated),
      schemaName: options.schemaName,
    });
    decorators.push(
      ApiExtraModels(envelopeDto),
      ApiResponse({
        status,
        description: options.description ?? '',
        type: envelopeDto,
      }),
    );
  }

  for (const errorStatus of options.errors ?? []) {
    decorators.push(
      ApiResponse({
        status: Number(errorStatus),
        description: '',
      }),
    );
  }

  return applyDecorators(...decorators);
}
