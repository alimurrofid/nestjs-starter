import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DATATABLE_QUERY_PARAMS,
  collectOpenApiLintProblems,
} from '../src/common/swagger/contract-rules.js';

interface SchemaObject {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, SchemaObject>;
  items?: SchemaObject;
  required?: string[];
  enum?: unknown[];
  allOf?: SchemaObject[];
  anyOf?: SchemaObject[];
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
  paths: Record<
    string,
    Record<string, OperationObject> & { parameters?: ParameterObject[] }
  >;
  components?: {
    schemas?: Record<string, SchemaObject>;
    securitySchemes?: Record<
      string,
      { type?: string; in?: string; name?: string }
    >;
  };
}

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
] as const;

const DATATABLE_OPERATIONS = [
  'products.list',
  'users.list',
  'roles.list',
  'permissions.list',
  'userAccess.list',
] as const;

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
] as const;

const openapiPath = join(import.meta.dirname, '..', 'contract', 'openapi.json');
const document = JSON.parse(readFileSync(openapiPath, 'utf8')) as DocumentShape;

const MUTATING = new Set(['post', 'put', 'patch', 'delete']);

function operations(): {
  path: string;
  method: string;
  operation: OperationObject;
}[] {
  const result: { path: string; method: string; operation: OperationObject }[] =
    [];
  for (const [path, pathItem] of Object.entries(document.paths)) {
    for (const [method, value] of Object.entries(pathItem)) {
      if (!MUTATING.has(method) && method !== 'get') continue;
      if (!value || typeof value !== 'object' || !('operationId' in value)) {
        continue;
      }
      result.push({ path, method, operation: value as OperationObject });
    }
  }
  return result;
}

function getOperation(operationId: string): OperationObject | undefined {
  return operations().find(
    (entry) => entry.operation.operationId === operationId,
  )?.operation;
}

function resolveRef(
  schema: SchemaObject | undefined,
): SchemaObject | undefined {
  if (!schema?.$ref) return schema;
  const name = schema.$ref.split('/').pop();
  return name ? document.components?.schemas?.[name] : undefined;
}

function successStatus(operation: OperationObject): string | undefined {
  return ['200', '201', '204'].find(
    (status) => operation.responses?.[status] !== undefined,
  );
}

function successSchema(
  operation: OperationObject | undefined,
  status = '200',
): SchemaObject | undefined {
  return operation?.responses?.[status]?.content?.['application/json']?.schema;
}

function acceptsNull(schema: SchemaObject | undefined): boolean {
  if (!schema) return false;
  if (Array.isArray(schema.type) && schema.type.includes('null')) return true;
  if (schema.type === 'null') return true;
  return Boolean(schema.anyOf?.some((item) => item.type === 'null'));
}

describe('OpenAPI contract', () => {
  it('passes all shared OpenAPI lint rules with zero problems', () => {
    expect(collectOpenApiLintProblems(document)).toEqual([]);
  });

  it('is a valid OpenAPI 3.1 document', () => {
    expect(document.openapi).toBe('3.1.0');
  });

  it('exposes every contract operation with a stable operationId', () => {
    const operationIds = operations().map(
      (entry) => entry.operation.operationId,
    );
    for (const expected of EXPECTED_OPERATIONS) {
      expect(operationIds).toContain(expected);
    }
  });

  it('has no duplicate operationIds', () => {
    const operationIds = operations().map(
      (entry) => entry.operation.operationId,
    );
    expect(new Set(operationIds).size).toBe(operationIds.length);
  });

  it('defines the access_token, refresh_token, and csrf security schemes', () => {
    const schemes = document.components?.securitySchemes ?? {};
    expect(schemes.access_token).toMatchObject({
      type: 'apiKey',
      in: 'cookie',
      name: 'access_token',
    });
    expect(schemes.refresh_token).toMatchObject({
      type: 'apiKey',
      in: 'cookie',
      name: 'refresh_token',
    });
    expect(schemes.csrf).toMatchObject({
      type: 'apiKey',
      in: 'header',
      name: 'X-CSRF-Token',
    });
  });

  it('documents accurate security requirements per operation', () => {
    expect(getOperation('auth.csrf')?.security).toEqual([]);
    expect(getOperation('health.check')?.security).toEqual([]);
    expect(getOperation('auth.login')?.security).toEqual([{ csrf: [] }]);
    expect(getOperation('auth.refresh')?.security).toEqual([
      { refresh_token: [], csrf: [] },
    ]);
    expect(getOperation('auth.logout')?.security).toEqual([
      { access_token: [], csrf: [] },
      { refresh_token: [], csrf: [] },
      { csrf: [] },
    ]);
    expect(getOperation('products.list')?.security).toEqual([
      { access_token: [] },
    ]);
    expect(getOperation('products.create')?.security).toEqual([
      { access_token: [], csrf: [] },
    ]);
  });

  it('ships the error envelope and pagination meta schemas', () => {
    const schemas = document.components?.schemas ?? {};
    expect(schemas.ErrorResponse?.properties).toHaveProperty('success');
    expect(schemas.ErrorResponse?.properties).toHaveProperty('code');
    expect(schemas.ErrorResponse?.properties).toHaveProperty('request_id');
    expect(schemas.PaginationMeta?.properties).toHaveProperty('last_page');
    expect(schemas.PaginationMeta?.properties).toHaveProperty('total');
  });

  it('generates non-empty DTO schemas with JSON Schema 3.1 nullability', () => {
    const schemas = document.components?.schemas ?? {};
    expect(JSON.stringify(schemas)).not.toMatch(/"nullable"\s*:/);
    for (const name of DTO_SCHEMAS) {
      const schema = schemas[name];
      expect(schema, `missing schema ${name}`).toBeDefined();
      expect(
        Object.keys(schema?.properties ?? {}).length,
        `empty schema ${name}`,
      ).toBeGreaterThan(0);
      expect(schema?.additionalProperties, `${name} additionalProperties`).toBe(
        false,
      );
    }
  });

  it('documents key DTO validation constraints', () => {
    const schemas = document.components?.schemas ?? {};
    expect(schemas.CreateUserDto?.properties?.username?.pattern).toBe(
      '^[a-zA-Z0-9._]+$',
    );
    expect(schemas.UpdateUserDto?.properties?.username?.pattern).toBe(
      '^[a-zA-Z0-9._]+$',
    );
    expect(acceptsNull(schemas.CreateUserDto?.properties?.email)).toBe(true);
    expect(schemas.CreateProductDto?.properties?.price?.maximum).toBe(
      9_999_999_999_999.99,
    );
    expect(schemas.CreateProductDto?.required).toEqual(
      expect.arrayContaining([
        'code',
        'name',
        'brand',
        'category',
        'unit',
        'price',
        'stock',
      ]),
    );
    expect(acceptsNull(schemas.CreateProductDto?.properties?.brand)).toBe(
      false,
    );
    expect(acceptsNull(schemas.CreateProductDto?.properties?.category)).toBe(
      false,
    );
    expect(acceptsNull(schemas.CreateProductDto?.properties?.unit)).toBe(false);
    expect(acceptsNull(schemas.CreateProductDto?.properties?.description)).toBe(
      true,
    );

    expect(schemas.CreatePermissionDto?.required).toEqual(
      expect.arrayContaining(['code', 'name', 'group_name']),
    );
    expect(
      acceptsNull(schemas.CreatePermissionDto?.properties?.group_name),
    ).toBe(false);
    expect(
      acceptsNull(schemas.CreatePermissionDto?.properties?.description),
    ).toBe(true);

    expect(schemas.CreateMenuDto?.required).toEqual(
      expect.arrayContaining(['code', 'name', 'permission_id', 'sort_order']),
    );
    expect(acceptsNull(schemas.CreateMenuDto?.properties?.parent_id)).toBe(
      true,
    );
    expect(acceptsNull(schemas.CreateMenuDto?.properties?.permission_id)).toBe(
      false,
    );
    expect(acceptsNull(schemas.CreateMenuDto?.properties?.sort_order)).toBe(
      false,
    );

    const reorderItems = schemas.ReorderMenusDto?.properties?.items;
    expect(reorderItems?.uniqueItems).toBe(true);
    expect(reorderItems?.items?.$ref).toBe(
      '#/components/schemas/ReorderItemDto',
    );
  });

  it('documents DataTable query parameters on every paginated list endpoint', () => {
    for (const operationId of DATATABLE_OPERATIONS) {
      const op = getOperation(operationId);
      const queryParams = new Set(
        (op?.parameters ?? [])
          .filter((parameter) => parameter.in === 'query')
          .map((parameter) => parameter.name),
      );
      for (const param of DATATABLE_QUERY_PARAMS) {
        expect(queryParams.has(param), `${operationId} missing ${param}`).toBe(
          true,
        );
      }
    }
  });

  it('documents /health with only 200 and 503', () => {
    const health = getOperation('health.check');
    expect(health).toBeDefined();
    expect(Object.keys(health?.responses ?? {}).sort()).toEqual(['200', '503']);
    expect(successSchema(health, '200')).toBeDefined();
    expect(successSchema(health, '503')).toBeDefined();
  });

  it('returns 200 (not 201) for bulk delete endpoints with a concrete response schema', () => {
    const bulkDeletes = operations().filter((entry) =>
      entry.operation.operationId?.endsWith('.bulkDelete'),
    );
    expect(bulkDeletes.length).toBe(5);
    for (const { operation } of bulkDeletes) {
      expect(
        operation.responses?.['200'],
        `${operation.operationId} 200`,
      ).toBeDefined();
      expect(
        operation.responses?.['201'],
        `${operation.operationId} 201`,
      ).toBeUndefined();

      const schema = successSchema(operation, '200');
      expect(schema?.$ref, `${operation.operationId} bulk envelope`).toBe(
        '#/components/schemas/BulkDeleteEnvelope',
      );
      const envelope = resolveRef(schema);
      const data = envelope?.properties?.data;
      expect(data?.$ref, `${operation.operationId} bulk data`).toBe(
        '#/components/schemas/BulkDeleteResult',
      );
      expect(resolveRef(data)?.properties?.deleted).toMatchObject({
        type: 'integer',
      });
    }
  });

  it('gives every non-204 operation a concrete success response schema and pagination meta', () => {
    for (const { operation } of operations()) {
      const status = successStatus(operation);
      expect(status, `${operation.operationId} success status`).toBeDefined();
      if (!status || status === '204') continue;
      const schema = successSchema(operation, status);
      expect(schema, `${operation.operationId} ${status} schema`).toBeDefined();
    }

    for (const operationId of DATATABLE_OPERATIONS) {
      const schema = successSchema(getOperation(operationId));
      const envelope = resolveRef(schema);
      expect(
        envelope?.properties?.data?.type,
        `${operationId} data array`,
      ).toBe('array');
      expect(envelope?.properties?.meta?.$ref, `${operationId} meta ref`).toBe(
        '#/components/schemas/PaginationMeta',
      );
    }
  });

  it('includes request/response examples aligned with runtime messages', () => {
    const required = [
      ...DATATABLE_OPERATIONS,
      'menus.tree',
      'dashboard.summary',
      'auth.login',
    ];
    for (const operationId of required) {
      const success = getOperation(operationId)?.responses?.['200'];
      const example = success?.content?.['application/json']?.example;
      expect(example, `${operationId} example`).toBeDefined();
    }

    const dashboard = getOperation('dashboard.summary')?.responses?.['200']
      ?.content?.['application/json']?.example as
      { message?: string } | undefined;
    expect(dashboard?.message).toBe('Dashboard summary.');

    const bulkDelete = getOperation('products.bulkDelete')?.responses?.['200']
      ?.content?.['application/json']?.example as
      { message?: string; data?: { deleted?: number } } | undefined;
    expect(bulkDelete?.message).toBe('Products deleted successfully.');
    expect(bulkDelete?.data?.deleted).toBe(3);
  });
});
