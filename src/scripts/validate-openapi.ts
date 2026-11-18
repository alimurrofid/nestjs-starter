import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Operation {
  operationId?: string;
  parameters?: { name?: string; in?: string }[];
  security?: Record<string, unknown>[];
  responses?: Record<
    string,
    { description?: string; content?: Record<string, unknown> }
  >;
  tags?: string[];
}

interface DocumentShape {
  openapi: string;
  info?: { title?: string; version?: string };
  paths: Record<string, Record<string, Operation>>;
  components?: {
    schemas?: Record<string, { type?: string; properties?: Record<string, unknown> }>;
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

const problems: string[] = [];

function fail(message: string): void {
  problems.push(message);
}

function main(): void {
  const file = join(import.meta.dirname, '..', '..', 'contract', 'openapi.json');
  const document = JSON.parse(readFileSync(file, 'utf8')) as DocumentShape;

  if (!document.openapi.startsWith('3.')) {
    fail(`Versi OpenAPI tidak valid: ${document.openapi}`);
  }

  const schemes = document.components?.securitySchemes ?? {};
  for (const name of ['access_token', 'refresh_token', 'csrf']) {
    if (!schemes[name]) fail(`securitySchemes.${name} tidak ada.`);
  }
  if (schemes.access_token && schemes.access_token.name !== 'access_token') {
    fail('securitySchemes.access_token harus memakai cookie access_token.');
  }

  const schemas = document.components?.schemas ?? {};
  for (const name of ['ErrorResponse', 'PaginationMeta']) {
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
      if (operationIds.has(operation.operationId)) {
        fail(`operationId duplikat: ${operation.operationId}`);
      }
      operationIds.add(operation.operationId);

      if (!operation.tags?.length) {
        fail(`${operation.operationId} tidak punya tag.`);
      }

      for (const status of ['401', '403', '422', '429', '500']) {
        const response = operation.responses?.[status];
        if (!response) {
          fail(`${operation.operationId} tidak mendokumentasikan response ${status}.`);
          continue;
        }
        if (!response.content?.['application/json']) {
          fail(`${operation.operationId} response ${status} tidak punya schema JSON.`);
        }
      }

      for (const requirement of operation.security ?? []) {
        for (const name of Object.keys(requirement)) {
          if (!schemes[name]) {
            fail(`${operation.operationId} memakai security scheme "${name}" yang tidak ada.`);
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
            fail(`${operation.operationId} tidak mendokumentasikan header ${header}.`);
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
