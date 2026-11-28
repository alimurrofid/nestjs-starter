export const CONTRACT_OPERATIONS = [
  'auth.csrf',
  'auth.login',
  'auth.refresh',
  'auth.logout',
  'auth.logoutAll',
  'auth.me',
  'auth.updateProfile',
  'auth.changePassword',
  'health.check',
  'products.list',
  'products.create',
  'products.show',
  'products.update',
  'products.delete',
  'products.bulkDelete',
  'users.list',
  'users.create',
  'users.show',
  'users.update',
  'users.delete',
  'users.bulkDelete',
  'roles.list',
  'roles.create',
  'roles.show',
  'roles.update',
  'roles.delete',
  'roles.bulkDelete',
  'permissions.list',
  'permissions.create',
  'permissions.update',
  'permissions.delete',
  'permissions.bulkDelete',
  'rolePermissions.list',
  'rolePermissions.update',
  'userAccess.list',
  'userAccess.update',
  'menus.tree',
  'menus.create',
  'menus.update',
  'menus.delete',
  'menus.bulkDelete',
  'menus.reorder',
  'dashboard.summary',
] as const;

export const DATATABLE_LIST_OPERATIONS = [
  'products.list',
  'users.list',
  'roles.list',
  'permissions.list',
  'userAccess.list',
] as const;

export const DATATABLE_QUERY_PARAMS = [
  'page',
  'per_page',
  'search',
  'sort',
  'dir',
  'filters',
] as const;

export const CONTRACT_DTO_SCHEMAS = [
  'LoginDto',
  'UpdateProfileDto',
  'ChangePasswordDto',
  'CreateProductDto',
  'UpdateProductDto',
  'BulkDeleteDto',
  'CreateUserDto',
  'UpdateUserDto',
  'CreateRoleDto',
  'UpdateRoleDto',
  'CreatePermissionDto',
  'UpdatePermissionDto',
  'SetRolePermissionsDto',
  'SetUserAccessDto',
  'CreateMenuDto',
  'UpdateMenuDto',
  'ReorderItemDto',
  'ReorderMenusDto',
] as const;

export const MUTATING_HTTP_METHODS = ['post', 'put', 'patch', 'delete'] as const;
export const ALL_HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
export const GENERIC_ERROR_STATUSES = ['400', '401', '403', '422', '429', '500'] as const;
export const TOKEN_ERROR_CODES = ['TOKEN_EXPIRED', 'TOKEN_REVOKED'] as const;

export const PUBLIC_OPERATIONS = new Set<string>(['auth.csrf', 'health.check']);
export const CSRF_ONLY_OPERATIONS = new Set<string>(['auth.login']);
export const REFRESH_OPERATIONS = new Set<string>(['auth.refresh', 'auth.logout']);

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
const DATATABLE_OPERATION_SET = new Set<string>(DATATABLE_LIST_OPERATIONS);

export interface OpenApiSchemaLike {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, OpenApiSchemaLike>;
  enum?: unknown[];
  additionalProperties?: unknown;
}

export interface OpenApiResponseLike {
  description?: string;
  content?: Record<string, { schema?: OpenApiSchemaLike; example?: unknown }>;
}

export interface OpenApiParameterLike {
  name?: string;
  in?: string;
}

export interface OpenApiOperationLike {
  operationId?: string;
  parameters?: OpenApiParameterLike[];
  security?: Record<string, string[]>[];
  responses?: Record<string, OpenApiResponseLike>;
  tags?: string[];
}

export interface OpenApiDocumentLike {
  openapi: string;
  paths: Record<string, Record<string, OpenApiOperationLike>>;
  components?: {
    schemas?: Record<string, OpenApiSchemaLike>;
    securitySchemes?: Record<string, { type?: string; in?: string; name?: string }>;
  };
}

export function expectedSecurityFor(
  operationId: string | undefined,
  method: string,
): Record<string, string[]>[] {
  if (!operationId || PUBLIC_OPERATIONS.has(operationId)) return [];
  if (CSRF_ONLY_OPERATIONS.has(operationId)) return [{ csrf: [] }];
  if (REFRESH_OPERATIONS.has(operationId)) {
    return [{ refresh_token: [], csrf: [] }];
  }
  if (MUTATING_METHOD_SET.has(method)) return [{ access_token: [], csrf: [] }];
  return [{ access_token: [] }];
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

export function collectOpenApiLintProblems(
  document: OpenApiDocumentLike,
  requiredResponseSchemas: string[],
): string[] {
  const problems: string[] = [];

  if (document.openapi !== '3.1.0') {
    problems.push(`Versi OpenAPI harus 3.1.0, ditemukan: ${document.openapi}`);
  }

  const schemes = document.components?.securitySchemes ?? {};
  for (const name of ['access_token', 'refresh_token', 'csrf']) {
    if (!schemes[name]) problems.push(`securitySchemes.${name} tidak ada.`);
  }
  if (schemes.access_token && schemes.access_token.name !== 'access_token') {
    problems.push('securitySchemes.access_token harus memakai cookie access_token.');
  }

  const schemas = document.components?.schemas ?? {};
  for (const name of ['ErrorResponse', 'PaginationMeta', ...requiredResponseSchemas]) {
    if (!schemas[name]) problems.push(`components.schemas.${name} tidak ada.`);
  }
  for (const name of CONTRACT_DTO_SCHEMAS) {
    const schema = schemas[name];
    if (!schema) {
      problems.push(`DTO schema ${name} tidak ada (plugin Swagger belum aktif?).`);
      continue;
    }
    if (!schema.properties || Object.keys(schema.properties).length === 0) {
      problems.push(
        `DTO schema ${name} kosong; codegen frontend akan menghasilkan tipe kosong.`,
      );
    }
    if (schema.additionalProperties !== false) {
      problems.push(`DTO schema ${name} harus memakai additionalProperties: false.`);
    }
  }

  const errorCodeEnum = schemas.ErrorResponse?.properties?.code?.enum;
  for (const code of TOKEN_ERROR_CODES) {
    if (!errorCodeEnum?.includes(code)) {
      problems.push(`ErrorResponse.code tidak memuat ${code}.`);
    }
  }
  if (JSON.stringify(schemas).includes('"nullable"')) {
    problems.push(
      'Schema masih memakai keyword nullable; OpenAPI 3.1 harus memakai type union.',
    );
  }

  const operationIds = new Set<string>();
  for (const [path, pathItem] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!TRACKED_HTTP_METHOD_SET.has(method)) continue;
      if (!operation.operationId) {
        problems.push(`${method.toUpperCase()} ${path} tidak punya operationId.`);
        continue;
      }
      const operationId = operation.operationId;
      if (operationIds.has(operationId)) {
        problems.push(`operationId duplikat: ${operationId}`);
      }
      operationIds.add(operationId);

      if (!operation.tags?.length) {
        problems.push(`${operationId} tidak punya tag.`);
      }

      const actualSecurity = JSON.stringify(operation.security ?? []);
      const expected = JSON.stringify(expectedSecurityFor(operationId, method));
      if (actualSecurity !== expected) {
        problems.push(
          `${operationId} security tidak akurat: ${actualSecurity}; diharapkan ${expected}.`,
        );
      }

      if (operationId === 'health.check') {
        const statuses = Object.keys(operation.responses ?? {}).sort();
        if (statuses.join(',') !== '200,503') {
          problems.push(
            `health.check hanya boleh 200 dan 503, ditemukan: ${statuses.join(', ')}.`,
          );
        }
        for (const status of ['200', '503']) {
          if (!successSchema(operation, status)) {
            problems.push(`health.check response ${status} tidak punya schema JSON.`);
          }
        }
      } else {
        for (const status of GENERIC_ERROR_STATUSES) {
          const response = operation.responses?.[status];
          if (!response) {
            problems.push(`${operationId} tidak mendokumentasikan response ${status}.`);
            continue;
          }
          if (!response.content?.['application/json']) {
            problems.push(`${operationId} response ${status} tidak punya schema JSON.`);
          }
          if (status === '429' && /lockout/i.test(response.description ?? '')) {
            problems.push(`${operationId} response 429 tidak boleh menyebut lockout.`);
          }
        }

        const status = successStatus(operation);
        if (!status) {
          problems.push(
            `${operationId} tidak punya response sukses 200, 201, atau 204.`,
          );
        } else if (status !== '204') {
          const schema = successSchema(operation, status);
          if (!schema) {
            problems.push(`${operationId} response ${status} tidak punya schema JSON.`);
          } else if (!schema.$ref && schema.type === 'object' && !schema.properties) {
            problems.push(
              `${operationId} response ${status} memakai schema object generik.`,
            );
          }
        }
      }

      if (operationId.endsWith('.bulkDelete')) {
        if (operation.responses?.['201']) {
          problems.push(`${operationId} tidak boleh mengembalikan 201.`);
        }
        const schema = successSchema(operation, '200');
        if (schema?.$ref !== '#/components/schemas/BulkDeleteEnvelope') {
          problems.push(`${operationId} response 200 harus memakai BulkDeleteEnvelope.`);
        }
      }

      for (const requirement of operation.security ?? []) {
        for (const name of Object.keys(requirement)) {
          if (!schemes[name]) {
            problems.push(
              `${operationId} memakai security scheme "${name}" yang tidak ada.`,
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
        for (const header of ['X-CSRF-Token', 'X-Requested-With']) {
          if (!headers.has(header)) {
            problems.push(`${operationId} tidak mendokumentasikan header ${header}.`);
          }
        }
      }

      if (DATATABLE_OPERATION_SET.has(operationId)) {
        const queryParams = new Set(
          (operation.parameters ?? [])
            .filter((parameter) => parameter.in === 'query')
            .map((parameter) => parameter.name),
        );
        for (const param of DATATABLE_QUERY_PARAMS) {
          if (!queryParams.has(param)) {
            problems.push(
              `${operationId} tidak mendokumentasikan query parameter DataTable "${param}".`,
            );
          }
        }
      }
    }
  }

  for (const operationId of CONTRACT_OPERATIONS) {
    if (!operationIds.has(operationId)) {
      problems.push(`operationId wajib tidak ditemukan: ${operationId}`);
    }
  }

  return problems;
}
