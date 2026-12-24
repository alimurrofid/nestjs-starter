import { HttpStatus, type INestApplication } from '@nestjs/common';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import type {
  OpenAPIObject,
  OperationObject,
  ParameterObject,
  ReferenceObject,
  ResponseObject,
  SchemaObject,
} from '@nestjs/swagger';
import { getSchemaPath } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { OPTIONAL_AUTH_KEY } from '../decorators/optional-auth.decorator.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { RESPONSE_MESSAGE_KEY } from '../decorators/response-message.decorator.js';
import {
  API_ENDPOINT_AUTH_KEY,
  type EndpointAuthMode,
} from './api-endpoint.decorator.js';
import {
  ALL_HTTP_METHODS,
  GENERIC_ERROR_STATUSES,
  MUTATING_HTTP_METHODS,
} from './contract-rules.js';
import { ErrorResponse } from './openapi.models.js';

const MUTATING_METHOD_SET = new Set<string>(MUTATING_HTTP_METHODS);

const ERROR_DESCRIPTIONS: Record<string, string> = {
  '400': 'Malformed request (invalid JSON).',
  '401': 'Unauthenticated or invalid session/token.',
  '403':
    'Missing permission, invalid CSRF token, or rejected by business rule.',
  '404': 'Resource not found.',
  '409': 'Duplicate resource or conflicting state.',
  '413': 'Request payload exceeds the allowed limit.',
  '422': 'Request validation failed.',
  '429': 'Rate limit exceeded.',
  '500': 'Internal server error (generic message, no stack trace).',
  '503': 'Service unavailable (maintenance or dependency down).',
};

const EXAMPLE_REQUEST_ID = '7f3a0d1e-2b3e-4c5d-9e6f-8a9b0c1d2e3f';
const EXAMPLE_TIMESTAMP = '2026-01-01T00:00:00.000Z';

const ERROR_EXAMPLES: Record<string, Record<string, unknown>> = {
  '400': {
    success: false,
    message: 'Invalid request format.',
    code: 'VALIDATION_ERROR',
    request_id: EXAMPLE_REQUEST_ID,
    timestamp: EXAMPLE_TIMESTAMP,
  },
  '401': {
    success: false,
    message: 'Unauthenticated.',
    code: 'UNAUTHENTICATED',
    request_id: EXAMPLE_REQUEST_ID,
    timestamp: EXAMPLE_TIMESTAMP,
  },
  '403': {
    success: false,
    message: 'You do not have permission to perform this action.',
    code: 'FORBIDDEN',
    request_id: EXAMPLE_REQUEST_ID,
    timestamp: EXAMPLE_TIMESTAMP,
  },
  '404': {
    success: false,
    message: 'Resource not found.',
    code: 'NOT_FOUND',
    request_id: EXAMPLE_REQUEST_ID,
    timestamp: EXAMPLE_TIMESTAMP,
  },
  '409': {
    success: false,
    message: 'Resource already exists or conflicts with current state.',
    code: 'CONFLICT',
    request_id: EXAMPLE_REQUEST_ID,
    timestamp: EXAMPLE_TIMESTAMP,
  },
  '413': {
    success: false,
    message: 'Request payload is too large.',
    code: 'PAYLOAD_TOO_LARGE',
    request_id: EXAMPLE_REQUEST_ID,
    timestamp: EXAMPLE_TIMESTAMP,
  },
  '422': {
    success: false,
    message: 'Validation failed.',
    code: 'VALIDATION_ERROR',
    errors: { name: ['name must be a string'] },
    request_id: EXAMPLE_REQUEST_ID,
    timestamp: EXAMPLE_TIMESTAMP,
  },
  '429': {
    success: false,
    message: 'Too many requests. Please try again later.',
    code: 'RATE_LIMITED',
    request_id: EXAMPLE_REQUEST_ID,
    timestamp: EXAMPLE_TIMESTAMP,
  },
  '500': {
    success: false,
    message: 'An internal server error occurred.',
    code: 'INTERNAL_ERROR',
    request_id: EXAMPLE_REQUEST_ID,
    timestamp: EXAMPLE_TIMESTAMP,
  },
  '503': {
    success: false,
    message: 'Service is currently unavailable.',
    code: 'SERVICE_UNAVAILABLE',
    request_id: EXAMPLE_REQUEST_ID,
    timestamp: EXAMPLE_TIMESTAMP,
  },
};

export interface RouteSwaggerMeta {
  isPublic: boolean;
  isOptionalAuth: boolean;
  authOverride?: EndpointAuthMode;
  responseMessage?: string;
}

export function defaultOperationId(
  controllerKey: string,
  methodKey: string,
): string {
  const resource = controllerKey.replace(/Controller$/, '');
  const prefix = resource.charAt(0).toLowerCase() + resource.slice(1);
  const action = methodKey === 'remove' ? 'delete' : methodKey;
  return `${prefix}.${action}`;
}

export function collectRouteMetadata(
  app: INestApplication,
): Map<string, RouteSwaggerMeta> {
  const result = new Map<string, RouteSwaggerMeta>();
  const modulesContainer = app.get(ModulesContainer);
  const reflector = app.get(Reflector);
  const scanner = new MetadataScanner();

  for (const moduleRef of modulesContainer.values()) {
    for (const wrapper of moduleRef.controllers.values()) {
      const instance = wrapper.instance as object | null | undefined;
      const metatype = wrapper.metatype;
      if (!instance || !metatype) continue;

      const prototype = Object.getPrototypeOf(instance) as Record<
        string,
        unknown
      >;
      for (const methodKey of scanner.getAllMethodNames(prototype)) {
        const handler = prototype[methodKey];
        if (typeof handler !== 'function') continue;

        const apiOperation = Reflect.getMetadata(
          'swagger/apiOperation',
          handler,
        ) as { operationId?: string } | undefined;
        const operationId =
          apiOperation?.operationId ??
          defaultOperationId(metatype.name, methodKey);

        result.set(operationId, {
          isPublic: Boolean(
            reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
              handler,
              metatype,
            ]),
          ),
          isOptionalAuth: Boolean(
            reflector.getAllAndOverride<boolean>(OPTIONAL_AUTH_KEY, [
              handler,
              metatype,
            ]),
          ),
          authOverride: reflector.get<EndpointAuthMode>(
            API_ENDPOINT_AUTH_KEY,
            handler,
          ),
          responseMessage: reflector.getAllAndOverride<string>(
            RESPONSE_MESSAGE_KEY,
            [handler, metatype],
          ),
        });
      }
    }
  }

  return result;
}

function resolveSecurity(
  meta: RouteSwaggerMeta | undefined,
  method: string,
): Record<string, string[]>[] {
  const isMutating = MUTATING_METHOD_SET.has(method);

  switch (meta?.authOverride) {
    case 'public':
      return [];
    case 'csrf':
      return [{ csrf: [] }];
    case 'refresh':
      return [{ refresh_token: [], csrf: [] }];
    case 'access':
      return isMutating
        ? [{ access_token: [], csrf: [] }]
        : [{ access_token: [] }];
  }

  if (meta?.isOptionalAuth) {
    return [
      { access_token: [], csrf: [] },
      { refresh_token: [], csrf: [] },
      { csrf: [] },
    ];
  }
  if (meta?.isPublic) {
    return isMutating ? [{ csrf: [] }] : [];
  }
  return isMutating ? [{ access_token: [], csrf: [] }] : [{ access_token: [] }];
}

function defaultRuntimeMessage(status: number, method: string): string {
  if (method.toUpperCase() === 'POST' && status === HttpStatus.CREATED) {
    return 'Created successfully.';
  }
  if (method.toUpperCase() === 'DELETE') {
    return 'Deleted successfully.';
  }
  return 'OK';
}

function errorResponse(status: string, description: string): ResponseObject {
  const example = ERROR_EXAMPLES[status];
  return {
    description,
    content: {
      'application/json': {
        schema: { $ref: getSchemaPath(ErrorResponse) },
        ...(example ? { example } : {}),
      },
    },
  };
}

function isReference(value: unknown): value is ReferenceObject {
  return Boolean(value && typeof value === 'object' && '$ref' in value);
}

function hasHeader(
  parameters: (ParameterObject | ReferenceObject)[],
  name: string,
): boolean {
  return parameters.some(
    (parameter) =>
      !isReference(parameter) &&
      parameter.in === 'header' &&
      parameter.name === name,
  );
}

function buildExampleFromSchema(
  node: SchemaObject | ReferenceObject | undefined,
  schemas: Record<string, SchemaObject | ReferenceObject>,
  seenRefs: Set<string>,
): unknown {
  if (!node) return undefined;

  if (isReference(node)) {
    const name = node.$ref.split('/').pop();
    if (!name) return undefined;
    if (seenRefs.has(name)) return undefined;
    const target = schemas[name];
    if (!target) return undefined;
    const nextSeen = new Set(seenRefs);
    nextSeen.add(name);
    return buildExampleFromSchema(target, schemas, nextSeen);
  }

  if ('example' in node && node.example !== undefined) {
    return node.example;
  }
  if ('const' in node && node.const !== undefined) {
    return node.const;
  }
  if (Array.isArray(node.enum) && node.enum.length > 0) {
    return node.enum[0];
  }
  if (Array.isArray(node.anyOf) && node.anyOf.length > 0) {
    const nonNull = node.anyOf.find(
      (candidate) => isReference(candidate) || candidate.type !== 'null',
    );
    return buildExampleFromSchema(nonNull ?? node.anyOf[0], schemas, seenRefs);
  }
  if (Array.isArray(node.allOf) && node.allOf.length > 0) {
    const merged: Record<string, unknown> = {};
    for (const part of node.allOf) {
      const value = buildExampleFromSchema(part, schemas, seenRefs);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        Object.assign(merged, value);
      }
    }
    return merged;
  }

  const primaryType = Array.isArray(node.type)
    ? (node.type.find((item) => item !== 'null') ?? node.type[0])
    : node.type;

  if (primaryType === 'array') {
    const itemExample = buildExampleFromSchema(
      node.items as SchemaObject | ReferenceObject | undefined,
      schemas,
      seenRefs,
    );
    return itemExample === undefined ? [] : [itemExample];
  }

  if (primaryType === 'object' || node.properties) {
    const out: Record<string, unknown> = {};
    for (const [key, propSchema] of Object.entries(node.properties ?? {})) {
      const propExample = buildExampleFromSchema(
        propSchema as SchemaObject | ReferenceObject,
        schemas,
        seenRefs,
      );
      if (propExample !== undefined) {
        out[key] = propExample;
      }
    }
    return out;
  }

  if (primaryType === 'boolean') return true;
  if (primaryType === 'integer') {
    return typeof node.minimum === 'number' ? Math.max(1, node.minimum) : 1;
  }
  if (primaryType === 'number') {
    return typeof node.minimum === 'number' ? Math.max(1, node.minimum) : 1;
  }
  if (primaryType === 'string') {
    if (node.format === 'date-time') return EXAMPLE_TIMESTAMP;
    if (node.format === 'email') return 'user@example.com';
    return 'string';
  }
  if (primaryType === 'null') return null;

  return undefined;
}

function applySuccessExample(
  operation: OperationObject,
  method: string,
  meta: RouteSwaggerMeta | undefined,
  schemas: Record<string, SchemaObject | ReferenceObject>,
): void {
  for (const status of ['200', '201'] as const) {
    const response = operation.responses?.[status];
    if (!response || '$ref' in response) continue;
    const jsonContent = response.content?.['application/json'];
    if (!jsonContent?.schema) continue;

    const example = buildExampleFromSchema(
      jsonContent.schema as SchemaObject | ReferenceObject,
      schemas,
      new Set<string>(),
    );
    if (example && typeof example === 'object' && !Array.isArray(example)) {
      const record = example as Record<string, unknown>;
      if ('success' in record) {
        record.message =
          meta?.responseMessage ??
          defaultRuntimeMessage(Number(status), method);
      }
      jsonContent.example = record;
    }
  }
}

/**
 * Applies `nestjs-zod` OpenAPI cleanup and cross-cutting contract enrichment:
 * path normalization, metadata-derived security, CSRF headers, error envelopes,
 * and schema-driven response examples.
 */
export function enrichOpenApiDocument(
  document: OpenAPIObject,
  routeMetaByOperationId: Map<string, RouteSwaggerMeta> = new Map(),
): OpenAPIObject {
  const cleaned = cleanupOpenApiDoc(document, { version: '3.1' });

  // Runtime app has global prefix `/api`, while OpenAPI `servers` already
  // defines `/api`. Normalize path keys to avoid `/api/api/...`.
  const normalizedPaths: OpenAPIObject['paths'] = {};
  for (const [pathKey, pathItem] of Object.entries(cleaned.paths ?? {})) {
    const normalizedKey = pathKey.replace(/^\/api(?=\/|$)/, '') || '/';
    normalizedPaths[normalizedKey] = pathItem;
  }
  cleaned.paths = normalizedPaths;

  cleaned.components ??= {};
  cleaned.components.schemas ??= {};
  const schemas = cleaned.components.schemas;

  for (const pathItem of Object.values(cleaned.paths)) {
    if (!pathItem) continue;

    for (const method of MUTATING_HTTP_METHODS) {
      const operation = pathItem[method] as OperationObject | undefined;
      if (!operation) continue;

      operation.parameters ??= [];
      if (!hasHeader(operation.parameters, 'X-Requested-With')) {
        operation.parameters.push({
          name: 'X-Requested-With',
          in: 'header',
          required: true,
          description: 'Must be XMLHttpRequest on all mutating requests.',
          schema: {
            type: 'string',
            enum: ['XMLHttpRequest'],
            default: 'XMLHttpRequest',
          },
        });
      }
    }

    for (const method of ALL_HTTP_METHODS) {
      const operation = pathItem[method] as OperationObject | undefined;
      if (!operation) continue;

      const meta = operation.operationId
        ? routeMetaByOperationId.get(operation.operationId)
        : undefined;

      operation.responses ??= {};
      operation.security = resolveSecurity(meta, method);
      applySuccessExample(operation, method, meta, schemas);

      if (operation.operationId === 'health.check') {
        for (const status of GENERIC_ERROR_STATUSES) {
          delete operation.responses[status];
        }
        operation.responses['503'] = errorResponse(
          '503',
          ERROR_DESCRIPTIONS['503'],
        );
        continue;
      }

      for (const status of Object.keys(operation.responses)) {
        if (ERROR_DESCRIPTIONS[status]) {
          operation.responses[status] = errorResponse(
            status,
            ERROR_DESCRIPTIONS[status],
          );
        }
      }
      for (const status of GENERIC_ERROR_STATUSES) {
        if (!operation.responses[status]) {
          operation.responses[status] = errorResponse(
            status,
            ERROR_DESCRIPTIONS[status],
          );
        }
      }
    }
  }

  return cleaned;
}
