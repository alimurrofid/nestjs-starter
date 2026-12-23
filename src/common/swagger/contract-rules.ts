export const DATATABLE_QUERY_PARAMS = [
  'page',
  'per_page',
  'search',
  'sort',
  'dir',
  'filters',
] as const;

export const MUTATING_HTTP_METHODS = [
  'post',
  'put',
  'patch',
  'delete',
] as const;
export const ALL_HTTP_METHODS = [
  'get',
  'post',
  'put',
  'patch',
  'delete',
] as const;
export const GENERIC_ERROR_STATUSES = [
  '400',
  '401',
  '403',
  '413',
  '422',
  '429',
  '500',
] as const;
export const TOKEN_ERROR_CODES = ['TOKEN_EXPIRED', 'TOKEN_REVOKED'] as const;

const MUTATING_METHOD_SET = new Set<string>(MUTATING_HTTP_METHODS);
const TRACKED_HTTP_METHOD_SET = new Set<string>([
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'head',
  'options',
]);

export interface OpenApiSchemaLike {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, OpenApiSchemaLike>;
  items?: OpenApiSchemaLike;
  required?: string[];
  enum?: unknown[];
  const?: unknown;
  allOf?: OpenApiSchemaLike[];
  anyOf?: OpenApiSchemaLike[];
  oneOf?: OpenApiSchemaLike[];
  additionalProperties?: unknown;
}

export interface OpenApiResponseLike {
  description?: string;
  content?: Record<string, { schema?: OpenApiSchemaLike; example?: unknown }>;
}

export interface OpenApiRequestBodyLike {
  content?: Record<string, { schema?: OpenApiSchemaLike }>;
}

export interface OpenApiParameterLike {
  name?: string;
  in?: string;
}

export interface OpenApiOperationLike {
  operationId?: string;
  parameters?: OpenApiParameterLike[];
  requestBody?: OpenApiRequestBodyLike;
  security?: Record<string, string[]>[];
  responses?: Record<string, OpenApiResponseLike>;
  tags?: string[];
}

export interface OpenApiDocumentLike {
  openapi: string;
  paths: Record<string, Record<string, OpenApiOperationLike>>;
  components?: {
    schemas?: Record<string, OpenApiSchemaLike>;
    securitySchemes?: Record<
      string,
      { type?: string; in?: string; name?: string }
    >;
  };
}

function successStatus(operation: OpenApiOperationLike): string | undefined {
  return ['200', '201', '204'].find(
    (status) => operation.responses?.[status] !== undefined,
  );
}

function successSchema(
  operation: OpenApiOperationLike,
  status: string,
): OpenApiSchemaLike | undefined {
  return operation.responses?.[status]?.content?.['application/json']?.schema;
}

function resolveSchemaRef(
  document: OpenApiDocumentLike,
  schema: OpenApiSchemaLike | undefined,
): OpenApiSchemaLike | undefined {
  if (!schema?.$ref) return schema;
  const name = schema.$ref.split('/').pop();
  return name ? document.components?.schemas?.[name] : undefined;
}

export function collectOpenApiLintProblems(
  document: OpenApiDocumentLike,
): string[] {
  const problems: string[] = [];

  if (document.openapi !== '3.1.0') {
    problems.push(`OpenAPI version must be 3.1.0, found: ${document.openapi}`);
  }

  const schemes = document.components?.securitySchemes ?? {};
  for (const name of ['access_token', 'refresh_token', 'csrf']) {
    if (!schemes[name]) problems.push(`securitySchemes.${name} is missing.`);
  }
  if (schemes.access_token && schemes.access_token.name !== 'access_token') {
    problems.push(
      'securitySchemes.access_token must use the access_token cookie.',
    );
  }

  const schemas = document.components?.schemas ?? {};
  for (const name of ['ErrorResponse', 'PaginationMeta']) {
    if (!schemas[name]) problems.push(`components.schemas.${name} is missing.`);
  }

  const errorCodeEnum = schemas.ErrorResponse?.properties?.code?.enum;
  for (const code of TOKEN_ERROR_CODES) {
    if (!errorCodeEnum?.includes(code)) {
      problems.push(`ErrorResponse.code does not include ${code}.`);
    }
  }
  if (JSON.stringify(schemas).includes('"nullable"')) {
    problems.push(
      'Schema still uses the nullable keyword; OpenAPI 3.1 must use type unions.',
    );
  }

  const operationIds = new Set<string>();
  const checkedBodySchemas = new Set<string>();

  for (const [path, pathItem] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!TRACKED_HTTP_METHOD_SET.has(method)) continue;
      if (!operation.operationId) {
        problems.push(
          `${method.toUpperCase()} ${path} is missing operationId.`,
        );
        continue;
      }
      const operationId = operation.operationId;
      if (operationIds.has(operationId)) {
        problems.push(`Duplicate operationId: ${operationId}`);
      }
      operationIds.add(operationId);

      if (!operation.tags?.length) {
        problems.push(`${operationId} is missing tags.`);
      }

      const bodySchemaRef =
        operation.requestBody?.content?.['application/json']?.schema?.$ref;
      if (bodySchemaRef) {
        const schemaName = bodySchemaRef.split('/').pop();
        if (schemaName && !checkedBodySchemas.has(schemaName)) {
          checkedBodySchemas.add(schemaName);
          const bodySchema = schemas[schemaName];
          if (!bodySchema) {
            problems.push(`DTO schema ${schemaName} not found.`);
          } else {
            if (
              !bodySchema.properties ||
              Object.keys(bodySchema.properties).length === 0
            ) {
              problems.push(
                `DTO schema ${schemaName} is empty; frontend codegen will emit an empty type.`,
              );
            }
            if (bodySchema.additionalProperties !== false) {
              problems.push(
                `DTO schema ${schemaName} must set additionalProperties: false.`,
              );
            }
          }
        }
      }

      if (operationId === 'health.check') {
        const statuses = Object.keys(operation.responses ?? {}).sort();
        if (statuses.join(',') !== '200,503') {
          problems.push(
            `health.check must only declare 200 and 503, found: ${statuses.join(', ')}.`,
          );
        }
        for (const status of ['200', '503']) {
          if (!successSchema(operation, status)) {
            problems.push(
              `health.check response ${status} is missing a JSON schema.`,
            );
          }
        }
      } else {
        for (const status of GENERIC_ERROR_STATUSES) {
          const response = operation.responses?.[status];
          if (!response) {
            problems.push(
              `${operationId} does not document response ${status}.`,
            );
            continue;
          }
          if (!response.content?.['application/json']) {
            problems.push(
              `${operationId} response ${status} is missing a JSON schema.`,
            );
          }
          if (status === '429' && /lockout/i.test(response.description ?? '')) {
            problems.push(
              `${operationId} response 429 must not mention lockout.`,
            );
          }
        }

        const status = successStatus(operation);
        if (!status) {
          problems.push(
            `${operationId} is missing a 200, 201, or 204 success response.`,
          );
        } else if (status !== '204') {
          const schema = successSchema(operation, status);
          if (!schema) {
            problems.push(
              `${operationId} response ${status} is missing a JSON schema.`,
            );
          } else if (
            !schema.$ref &&
            schema.type === 'object' &&
            !schema.properties
          ) {
            problems.push(
              `${operationId} response ${status} uses a generic object schema.`,
            );
          }
        }
      }

      if (operationId.endsWith('.bulkDelete')) {
        if (operation.responses?.['201']) {
          problems.push(`${operationId} must not return 201.`);
        }
        const envelope = resolveSchemaRef(
          document,
          successSchema(operation, '200'),
        );
        const data = resolveSchemaRef(document, envelope?.properties?.data);
        if (!data?.properties?.deleted) {
          problems.push(
            `${operationId} response 200 must include data.deleted.`,
          );
        }
      }

      for (const requirement of operation.security ?? []) {
        for (const name of Object.keys(requirement)) {
          if (!schemes[name]) {
            problems.push(
              `${operationId} references unknown security scheme "${name}".`,
            );
          }
        }
      }

      if (MUTATING_METHOD_SET.has(method)) {
        const headers = new Set(
          (operation.parameters ?? [])
            .filter((parameter) => parameter.in === 'header')
            .map((parameter) => parameter.name),
        );
        if (!headers.has('X-Requested-With')) {
          problems.push(
            `${operationId} does not document the X-Requested-With header.`,
          );
        }
      }

      const queryParams = new Set(
        (operation.parameters ?? [])
          .filter((parameter) => parameter.in === 'query')
          .map((parameter) => parameter.name),
      );
      if (queryParams.has('page') || queryParams.has('per_page')) {
        for (const param of DATATABLE_QUERY_PARAMS) {
          if (!queryParams.has(param)) {
            problems.push(
              `${operationId} does not document DataTable query parameter "${param}".`,
            );
          }
        }
        const envelope = resolveSchemaRef(
          document,
          successSchema(operation, '200'),
        );
        if (
          envelope?.properties?.meta?.$ref !==
          '#/components/schemas/PaginationMeta'
        ) {
          problems.push(
            `${operationId} response 200 must include PaginationMeta meta.`,
          );
        }
      }
    }
  }

  return problems;
}
