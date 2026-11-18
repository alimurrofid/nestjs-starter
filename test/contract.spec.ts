import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface ParameterObject {
  name?: string;
  in?: string;
}

interface ResponseObject {
  description?: string;
  content?: Record<string, { schema?: unknown; example?: unknown }>;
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
    schemas?: Record<string, { type?: string; properties?: Record<string, unknown> }>;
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
  'CreateProductDto',
  'UpdateProductDto',
  'CreateUserDto',
  'UpdateUserDto',
  'CreateRoleDto',
  'CreatePermissionDto',
  'SetRolePermissionsDto',
  'SetUserAccessDto',
  'CreateMenuDto',
  'UpdateMenuDto',
];

const MUTATING = new Set(['post', 'put', 'patch', 'delete']);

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

describe('OpenAPI contract', () => {
  it('is a valid OpenAPI 3 document', () => {
    expect(document.openapi).toMatch(/^3\./);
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

  it('ships the error envelope and pagination meta schemas', () => {
    const schemas = document.components?.schemas ?? {};
    expect(schemas.ErrorResponse?.properties).toHaveProperty('success');
    expect(schemas.ErrorResponse?.properties).toHaveProperty('code');
    expect(schemas.ErrorResponse?.properties).toHaveProperty('request_id');
    expect(schemas.PaginationMeta?.properties).toHaveProperty('last_page');
    expect(schemas.PaginationMeta?.properties).toHaveProperty('total');
  });

  it('generates non-empty DTO schemas for frontend codegen', () => {
    const schemas = document.components?.schemas ?? {};
    for (const name of DTO_SCHEMAS) {
      const schema = schemas[name];
      expect(schema, `missing schema ${name}`).toBeDefined();
      expect(Object.keys(schema?.properties ?? {}).length, `empty schema ${name}`).toBeGreaterThan(0);
    }
  });

  it('documents every operation with a tag and error responses', () => {
    for (const { operation } of operations()) {
      expect(operation.tags?.length, `${operation.operationId} tags`).toBeGreaterThan(0);
      for (const status of ['401', '403', '422', '429', '500']) {
        const response = operation.responses?.[status];
        expect(response, `${operation.operationId} missing ${status}`).toBeDefined();
        expect(response?.content?.['application/json'], `${operation.operationId} ${status} JSON`).toBeDefined();
      }
    }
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

  it('returns 200 (not 201) for bulk delete endpoints', () => {
    const bulkDeletes = operations().filter((entry) =>
      entry.operation.operationId?.endsWith('.bulkDelete'),
    );
    expect(bulkDeletes.length).toBe(5);
    for (const { operation } of bulkDeletes) {
      expect(operation.responses?.['200'], `${operation.operationId} 200`).toBeDefined();
      expect(operation.responses?.['201'], `${operation.operationId} 201`).toBeUndefined();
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
      const entry = operations().find((item) => item.operation.operationId === operationId);
      const success = entry?.operation.responses?.['200'];
      const example = success?.content?.['application/json']?.example;
      expect(example, `${operationId} example`).toBeDefined();
    }
  });
});
