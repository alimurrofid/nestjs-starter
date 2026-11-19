import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface SchemaObject {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, SchemaObject>;
  items?: SchemaObject;
  required?: string[];
  enum?: unknown[];
  allOf?: SchemaObject[];
  pattern?: string;
  maximum?: number;
  uniqueItems?: boolean;
  additionalProperties?: unknown;
}

interface ParameterObject {
  name?: string;
  in?: string;
}

interface ResponseObject {
  description?: string;
  content?: Record<string, { schema?: SchemaObject; example?: unknown }>;
}

interface OperationObject {
  operationId?: string;
  tags?: string[];
  security?: Record<string, string[]>[];
  parameters?: ParameterObject[];
  responses?: Record<string, ResponseObject>;
}

interface DocumentShape {
  openapi: string;
  paths: Record<string, Record<string, OperationObject> & { parameters?: ParameterObject[] }>;
  components?: {
    schemas?: Record<string, SchemaObject>;
    securitySchemes?: Record<string, { type?: string; in?: string; name?: string }>;
  };
}

const openapiPath = join(import.meta.dirname, '..', 'contract', 'openapi.json');
const document = JSON.parse(readFileSync(openapiPath, 'utf8')) as DocumentShape;

const EXPECTED_OPERATIONS = [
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

const MUTATING = new Set(['post', 'put', 'patch', 'delete']);

const PUBLIC_OPERATIONS = new Set(['auth.csrf', 'health.check']);
const CSRF_ONLY_OPERATIONS = new Set(['auth.login']);
const REFRESH_OPERATIONS = new Set(['auth.refresh', 'auth.logout']);

function operations(): { path: string; method: string; operation: OperationObject }[] {
  const result: { path: string; method: string; operation: OperationObject }[] = [];
  for (const [path, pathItem] of Object.entries(document.paths)) {
    for (const [method, value] of Object.entries(pathItem)) {
      if (!MUTATING.has(method) && method !== 'get') continue;
      if (!value || typeof value !== 'object' || !('operationId' in value)) continue;
      result.push({ path, method, operation: value as OperationObject });
    }
  }
  return result;
}

function getOperation(operationId: string): OperationObject | undefined {
  return operations().find((entry) => entry.operation.operationId === operationId)?.operation;
}

function resolveRef(schema: SchemaObject | undefined): SchemaObject | undefined {
  if (!schema?.$ref) return schema;
  const name = schema.$ref.split('/').pop();
  return name ? document.components?.schemas?.[name] : undefined;
}

function successStatus(operation: OperationObject): string | undefined {
  return ['200', '201', '204'].find((status) => operation.responses?.[status] !== undefined);
}

function successSchema(
  operation: OperationObject | undefined,
  status = '200',
): SchemaObject | undefined {
  return operation?.responses?.[status]?.content?.['application/json']?.schema;
}

function expectedSecurity(
  operationId: string | undefined,
  method: string,
): Record<string, string[]>[] {
  if (!operationId || PUBLIC_OPERATIONS.has(operationId)) return [];
  if (CSRF_ONLY_OPERATIONS.has(operationId)) return [{ csrf: [] }];
  if (REFRESH_OPERATIONS.has(operationId)) {
    return [{ refresh_token: [], csrf: [] }];
  }
  if (MUTATING.has(method)) return [{ access_token: [], csrf: [] }];
  return [{ access_token: [] }];
}

describe('OpenAPI contract', () => {
  it('is a valid OpenAPI 3.1 document', () => {
    expect(document.openapi).toBe('3.1.0');
  });

  it('exposes every contract operation with a stable operationId', () => {
    const operationIds = operations().map((entry) => entry.operation.operationId);
    for (const expected of EXPECTED_OPERATIONS) {
      expect(operationIds).toContain(expected);
    }
  });

  it('has no duplicate operationIds', () => {
    const operationIds = operations().map((entry) => entry.operation.operationId);
    expect(new Set(operationIds).size).toBe(operationIds.length);
  });

  it('defines the access_token, refresh_token, and csrf security schemes', () => {
    const schemes = document.components?.securitySchemes ?? {};
    expect(schemes.access_token).toMatchObject({ type: 'apiKey', in: 'cookie', name: 'access_token' });
    expect(schemes.refresh_token).toMatchObject({ type: 'apiKey', in: 'cookie', name: 'refresh_token' });
    expect(schemes.csrf).toMatchObject({ type: 'apiKey', in: 'header', name: 'X-CSRF-Token' });
  });

  it('never references an undefined security scheme', () => {
    const schemes = document.components?.securitySchemes ?? {};
    for (const { operation } of operations()) {
      for (const requirement of operation.security ?? []) {
        for (const name of Object.keys(requirement)) {
          expect(schemes).toHaveProperty(name);
        }
      }
    }
  });

  it('documents accurate security requirements per operation', () => {
    for (const { method, operation } of operations()) {
      expect(
        operation.security ?? [],
        `${operation.operationId} security`,
      ).toEqual(expectedSecurity(operation.operationId, method));
    }
  });

  it('ships the error envelope and pagination meta schemas', () => {
    const schemas = document.components?.schemas ?? {};
    expect(schemas.ErrorResponse?.properties).toHaveProperty('success');
    expect(schemas.ErrorResponse?.properties).toHaveProperty('code');
    expect(schemas.ErrorResponse?.properties).toHaveProperty('request_id');
    expect(schemas.PaginationMeta?.properties).toHaveProperty('last_page');
    expect(schemas.PaginationMeta?.properties).toHaveProperty('total');
  });

  it('includes the token error codes in the error enum', () => {
    const schemas = document.components?.schemas ?? {};
    expect(schemas.ErrorResponse?.properties?.code?.enum).toEqual(
      expect.arrayContaining(['TOKEN_EXPIRED', 'TOKEN_REVOKED']),
    );
  });

  it('uses JSON Schema 3.1 nullability instead of the legacy nullable keyword', () => {
    expect(JSON.stringify(document.components?.schemas ?? {})).not.toMatch(/"nullable"\s*:/);
  });

  it('generates non-empty DTO schemas for frontend codegen', () => {
    const schemas = document.components?.schemas ?? {};
    for (const name of DTO_SCHEMAS) {
      const schema = schemas[name];
      expect(schema, `missing schema ${name}`).toBeDefined();
      expect(Object.keys(schema?.properties ?? {}).length, `empty schema ${name}`).toBeGreaterThan(0);
      expect(schema?.additionalProperties, `${name} additionalProperties`).toBe(false);
    }
  });

  it('documents key DTO validation constraints', () => {
    const schemas = document.components?.schemas ?? {};
    expect(schemas.CreateUserDto?.properties?.username?.pattern).toBe('^[a-zA-Z0-9._]+$');
    expect(schemas.UpdateUserDto?.properties?.username?.pattern).toBe('^[a-zA-Z0-9._]+$');
    expect(schemas.CreateUserDto?.properties?.email?.type).toEqual(['string', 'null']);
    expect(schemas.CreateProductDto?.properties?.price?.maximum).toBe(9_999_999_999_999.99);

    const reorderItems = schemas.ReorderMenusDto?.properties?.items;
    expect(reorderItems?.uniqueItems).toBe(true);
    expect(reorderItems?.items?.$ref).toBe('#/components/schemas/ReorderItemDto');
  });

  it('documents every operation with a tag and generic error responses', () => {
    for (const { operation } of operations()) {
      expect(operation.tags?.length, `${operation.operationId} tags`).toBeGreaterThan(0);
      if (operation.operationId === 'health.check') continue;
      for (const status of ['400', '401', '403', '422', '429', '500']) {
        const response = operation.responses?.[status];
        expect(response, `${operation.operationId} missing ${status}`).toBeDefined();
        expect(response?.content?.['application/json'], `${operation.operationId} ${status} JSON`).toBeDefined();
      }
      expect(operation.responses?.['429']?.description ?? '').not.toMatch(/lockout/i);
    }
  });

  it('documents operation-specific 404 and 409 errors', () => {
    expect(getOperation('products.create')?.responses?.['409']).toBeDefined();
    expect(getOperation('products.show')?.responses?.['404']).toBeDefined();
    expect(getOperation('users.update')?.responses?.['409']).toBeDefined();
    expect(getOperation('roles.delete')?.responses?.['409']).toBeDefined();
    expect(getOperation('health.check')?.responses?.['404']).toBeUndefined();
  });

  it('documents /health with only 200 and 503', () => {
    const health = getOperation('health.check');
    expect(health).toBeDefined();
    expect(Object.keys(health?.responses ?? {}).sort()).toEqual(['200', '503']);
    for (const status of ['401', '403', '422', '429', '500']) {
      expect(health?.responses?.[status], `health must not document ${status}`).toBeUndefined();
    }
    expect(successSchema(health, '200')).toBeDefined();
    expect(successSchema(health, '503')).toBeDefined();
  });

  it('documents CSRF headers on every mutation', () => {
    for (const { method, operation } of operations()) {
      if (!MUTATING.has(method)) continue;
      const headers = new Set(
        (operation.parameters ?? [])
          .filter((parameter) => parameter.in === 'header')
          .map((parameter) => parameter.name),
      );
      expect(headers.has('X-CSRF-Token'), `${operation.operationId} X-CSRF-Token`).toBe(true);
      expect(headers.has('X-Requested-With'), `${operation.operationId} X-Requested-With`).toBe(true);
    }
  });

  it('returns 200 (not 201) for bulk delete endpoints with a concrete response schema', () => {
    const bulkDeletes = operations().filter((entry) =>
      entry.operation.operationId?.endsWith('.bulkDelete'),
    );
    expect(bulkDeletes.length).toBe(5);
    for (const { operation } of bulkDeletes) {
      expect(operation.responses?.['200'], `${operation.operationId} 200`).toBeDefined();
      expect(operation.responses?.['201'], `${operation.operationId} 201`).toBeUndefined();

      const schema = successSchema(operation, '200');
      expect(schema?.$ref, `${operation.operationId} bulk envelope`).toBe(
        '#/components/schemas/BulkDeleteEnvelope',
      );
      const envelope = resolveRef(schema);
      const data = envelope?.properties?.data;
      expect(data?.$ref, `${operation.operationId} bulk data`).toBe(
        '#/components/schemas/BulkDeleteResult',
      );
      expect(resolveRef(data)?.properties?.deleted).toMatchObject({ type: 'integer' });
    }
  });

  it('gives every non-204 operation a concrete success response schema', () => {
    for (const { operation } of operations()) {
      const status = successStatus(operation);
      expect(status, `${operation.operationId} success status`).toBeDefined();
      if (!status || status === '204') continue;

      const schema = successSchema(operation, status);
      expect(schema, `${operation.operationId} ${status} schema`).toBeDefined();
      expect(JSON.stringify(schema), `${operation.operationId} generic object schema`).not.toBe(
        '{"type":"object"}',
      );
    }
  });

  it('references PaginationMeta from every paginated list response', () => {
    const paginated = [
      'products.list',
      'users.list',
      'roles.list',
      'permissions.list',
      'userAccess.list',
    ];
    for (const operationId of paginated) {
      const schema = successSchema(getOperation(operationId));
      const envelope = resolveRef(schema);
      expect(envelope?.properties?.data?.type, `${operationId} data array`).toBe('array');
      expect(envelope?.properties?.meta?.$ref, `${operationId} meta ref`).toBe(
        '#/components/schemas/PaginationMeta',
      );
    }
  });

  it('includes request/response examples for list resources', () => {
    const required = [
      'products.list',
      'users.list',
      'roles.list',
      'permissions.list',
      'userAccess.list',
      'menus.tree',
      'dashboard.summary',
      'auth.login',
    ];
    for (const operationId of required) {
      const success = getOperation(operationId)?.responses?.['200'];
      const example = success?.content?.['application/json']?.example;
      expect(example, `${operationId} example`).toBeDefined();
    }
  });

  it('keeps examples aligned with runtime response messages', () => {
    const dashboard = getOperation('dashboard.summary')?.responses?.['200']?.content?.['application/json']
      ?.example as { message?: string } | undefined;
    expect(dashboard?.message).toBe('OK');

    const bulkDelete = getOperation('products.bulkDelete')?.responses?.['200']?.content?.[
      'application/json'
    ]?.example as { message?: string; data?: { deleted?: number } } | undefined;
    expect(bulkDelete?.message).toBe('Produk berhasil dihapus.');
    expect(bulkDelete?.data?.deleted).toBe(3);
  });
});
