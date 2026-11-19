import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RESPONSE_SCHEMAS } from '../common/swagger/openapi.models.js';

interface SchemaObject {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, SchemaObject>;
  enum?: unknown[];
  additionalProperties?: unknown;
}

interface MediaTypeObject {
  schema?: SchemaObject;
  example?: unknown;
}

interface ResponseObject {
  description?: string;
  content?: Record<string, MediaTypeObject>;
}

interface Operation {
  operationId?: string;
  parameters?: { name?: string; in?: string }[];
  security?: Record<string, unknown>[];
  responses?: Record<string, ResponseObject>;
  tags?: string[];
}

interface DocumentShape {
  openapi: string;
  info?: { title?: string; version?: string };
  paths: Record<string, Record<string, Operation>>;
  components?: {
    schemas?: Record<string, SchemaObject>;
    securitySchemes?: Record<string, { type?: string; in?: string; name?: string }>;
  };
}

const REQUIRED_OPERATIONS = [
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
];

const MUTATING = new Set(['post', 'put', 'patch', 'delete']);
const GENERIC_ERROR_STATUSES = ['400', '401', '403', '422', '429', '500'];
const TOKEN_ERROR_CODES = ['TOKEN_EXPIRED', 'TOKEN_REVOKED'];
const DTO_SCHEMAS = [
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
];

const PUBLIC_OPERATIONS = new Set(['auth.csrf', 'health.check']);
const CSRF_ONLY_OPERATIONS = new Set(['auth.login']);
const REFRESH_OPERATIONS = new Set(['auth.refresh', 'auth.logout']);

const problems: string[] = [];

function fail(message: string): void {
  problems.push(message);
}

function expectedSecurity(
  operationId: string | undefined,
  method: string,
): Record<string, unknown>[] {
  if (!operationId || PUBLIC_OPERATIONS.has(operationId)) return [];
  if (CSRF_ONLY_OPERATIONS.has(operationId)) return [{ csrf: [] }];
  if (REFRESH_OPERATIONS.has(operationId)) {
    return [{ refresh_token: [], csrf: [] }];
  }
  if (MUTATING.has(method)) return [{ access_token: [], csrf: [] }];
  return [{ access_token: [] }];
}

function successStatus(operation: Operation): string | undefined {
  return ['200', '201', '204'].find((status) => operation.responses?.[status] !== undefined);
}

function successSchema(operation: Operation, status: string): SchemaObject | undefined {
  return operation.responses?.[status]?.content?.['application/json']?.schema;
}

function main(): void {
  const file = join(import.meta.dirname, '..', '..', 'contract', 'openapi.json');
  const document = JSON.parse(readFileSync(file, 'utf8')) as DocumentShape;

  if (document.openapi !== '3.1.0') {
    fail(`Versi OpenAPI harus 3.1.0, ditemukan: ${document.openapi}`);
  }

  const schemes = document.components?.securitySchemes ?? {};
  for (const name of ['access_token', 'refresh_token', 'csrf']) {
    if (!schemes[name]) fail(`securitySchemes.${name} tidak ada.`);
  }
  if (schemes.access_token && schemes.access_token.name !== 'access_token') {
    fail('securitySchemes.access_token harus memakai cookie access_token.');
  }

  const schemas = document.components?.schemas ?? {};
  for (const name of ['ErrorResponse', 'PaginationMeta', ...Object.keys(RESPONSE_SCHEMAS)]) {
    if (!schemas[name]) fail(`components.schemas.${name} tidak ada.`);
  }
  for (const name of DTO_SCHEMAS) {
    const schema = schemas[name];
    if (!schema) {
      fail(`DTO schema ${name} tidak ada (plugin Swagger belum aktif?).`);
      continue;
    }
    if (!schema.properties || Object.keys(schema.properties).length === 0) {
      fail(`DTO schema ${name} kosong; codegen frontend akan menghasilkan tipe kosong.`);
    }
    if (schema.additionalProperties !== false) {
      fail(`DTO schema ${name} harus memakai additionalProperties: false.`);
    }
  }

  const errorCodeEnum = schemas.ErrorResponse?.properties?.code?.enum;
  for (const code of TOKEN_ERROR_CODES) {
    if (!errorCodeEnum?.includes(code)) {
      fail(`ErrorResponse.code tidak memuat ${code}.`);
    }
  }
  if (JSON.stringify(schemas).includes('"nullable"')) {
    fail('Schema masih memakai keyword nullable; OpenAPI 3.1 harus memakai type union.');
  }

  const operationIds = new Set<string>();
  for (const [path, pathItem] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method)) {
        continue;
      }
      if (!operation.operationId) {
        fail(`${method.toUpperCase()} ${path} tidak punya operationId.`);
        continue;
      }
      const operationId = operation.operationId;
      if (operationIds.has(operationId)) {
        fail(`operationId duplikat: ${operationId}`);
      }
      operationIds.add(operationId);

      if (!operation.tags?.length) {
        fail(`${operationId} tidak punya tag.`);
      }

      const actualSecurity = JSON.stringify(operation.security ?? []);
      const expected = JSON.stringify(expectedSecurity(operationId, method));
      if (actualSecurity !== expected) {
        fail(
          `${operationId} security tidak akurat: ${actualSecurity}; diharapkan ${expected}.`,
        );
      }

      if (operationId === 'health.check') {
        const statuses = Object.keys(operation.responses ?? {}).sort();
        if (statuses.join(',') !== '200,503') {
          fail(`health.check hanya boleh 200 dan 503, ditemukan: ${statuses.join(', ')}.`);
        }
        for (const status of ['200', '503']) {
          if (!successSchema(operation, status)) {
            fail(`health.check response ${status} tidak punya schema JSON.`);
          }
        }
      } else {
        for (const status of GENERIC_ERROR_STATUSES) {
          const response = operation.responses?.[status];
          if (!response) {
            fail(`${operationId} tidak mendokumentasikan response ${status}.`);
            continue;
          }
          if (!response.content?.['application/json']) {
            fail(`${operationId} response ${status} tidak punya schema JSON.`);
          }
          if (status === '429' && /lockout/i.test(response.description ?? '')) {
            fail(`${operationId} response 429 tidak boleh menyebut lockout.`);
          }
        }

        const status = successStatus(operation);
        if (!status) {
          fail(`${operationId} tidak punya response sukses 200, 201, atau 204.`);
        } else if (status !== '204') {
          const schema = successSchema(operation, status);
          if (!schema) {
            fail(`${operationId} response ${status} tidak punya schema JSON.`);
          } else if (!schema.$ref && schema.type === 'object' && !schema.properties) {
            fail(`${operationId} response ${status} memakai schema object generik.`);
          }
        }
      }

      if (operationId.endsWith('.bulkDelete')) {
        const schema = successSchema(operation, '200');
        if (schema?.$ref !== '#/components/schemas/BulkDeleteEnvelope') {
          fail(`${operationId} response 200 harus memakai BulkDeleteEnvelope.`);
        }
      }

      for (const requirement of operation.security ?? []) {
        for (const name of Object.keys(requirement)) {
          if (!schemes[name]) {
            fail(`${operationId} memakai security scheme "${name}" yang tidak ada.`);
          }
        }
      }

      if (MUTATING.has(method)) {
        const headers = new Set(
          (operation.parameters ?? [])
            .filter((parameter) => parameter.in === 'header')
            .map((parameter) => parameter.name),
        );
        for (const header of ['X-CSRF-Token', 'X-Requested-With']) {
          if (!headers.has(header)) {
            fail(`${operationId} tidak mendokumentasikan header ${header}.`);
          }
        }
      }
    }
  }

  for (const operationId of REQUIRED_OPERATIONS) {
    if (!operationIds.has(operationId)) {
      fail(`operationId wajib tidak ditemukan: ${operationId}`);
    }
  }

  if (problems.length > 0) {
    console.error(`OpenAPI lint gagal (${problems.length} masalah):`);
    for (const problem of problems) console.error(` - ${problem}`);
    process.exit(1);
  }

  console.log(
    `OpenAPI valid: ${operationIds.size} operasi, ${Object.keys(schemas).length} schema.`,
  );
}

main();
