import type {
  OpenAPIObject,
  OperationObject,
  ParameterObject,
  ReferenceObject,
  ResponseObject,
  SecurityRequirementObject,
} from '@nestjs/swagger';
import { getSchemaPath } from '@nestjs/swagger';
import { ErrorResponse, RESPONSE_SCHEMAS } from './openapi.models.js';

const MUTATING_METHODS = ['post', 'put', 'patch', 'delete'] as const;
const ALL_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
const GENERIC_ERROR_STATUSES = ['400', '401', '403', '422', '429', '500'] as const;

const ERROR_DESCRIPTIONS: Record<string, string> = {
  '400': 'Request malformed (JSON tidak valid).',
  '401': 'Belum terautentikasi atau sesi/token tidak valid.',
  '403': 'Tidak punya permission, CSRF tidak valid, atau aturan bisnis menolak.',
  '404': 'Resource tidak ditemukan.',
  '409': 'Duplikat atau konflik state.',
  '422': 'Validasi request gagal.',
  '429': 'Rate limit terlampaui.',
  '500': 'Kesalahan internal server (pesan generik, tanpa stack trace).',
  '503': 'Layanan tidak tersedia (maintenance atau dependency down).',
};

const REQUEST_DTO_SCHEMAS = [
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

const OPERATION_ERROR_STATUSES: Record<string, string[]> = {
  'products.create': ['409'],
  'products.show': ['404'],
  'products.update': ['404', '409'],
  'products.delete': ['404'],
  'users.create': ['409'],
  'users.show': ['404'],
  'users.update': ['404', '409'],
  'users.delete': ['404', '409'],
  'users.bulkDelete': ['409'],
  'roles.create': ['409'],
  'roles.show': ['404'],
  'roles.update': ['404', '409'],
  'roles.delete': ['404', '409'],
  'roles.bulkDelete': ['409'],
  'permissions.create': ['409'],
  'permissions.update': ['404'],
  'permissions.delete': ['404', '409'],
  'permissions.bulkDelete': ['409'],
  'rolePermissions.update': ['404', '409'],
  'userAccess.update': ['404', '409'],
  'menus.create': ['409'],
  'menus.update': ['404'],
  'menus.delete': ['404'],
  'menus.reorder': ['404'],
};


type SuccessStatus = '200' | '201' | '204';

interface SuccessDocumentation {
  status: SuccessStatus;
  description: string;
  schema?: string;
}

const SUCCESS_RESPONSES: Record<string, SuccessDocumentation> = {
  'auth.csrf': {
    status: '200',
    schema: 'CsrfEnvelope',
    description: 'CSRF token dibuat atau dikembalikan; cookie csrf_token ditetapkan.',
  },
  'auth.login': {
    status: '200',
    schema: 'AuthContextEnvelope',
    description: 'Login berhasil; cookie auth ditetapkan.',
  },
  'auth.refresh': {
    status: '200',
    schema: 'AuthContextEnvelope',
    description: 'Refresh token dirotasi; cookie auth baru ditetapkan.',
  },
  'auth.logout': {
    status: '204',
    description: 'Session saat ini dicabut dan seluruh cookie auth dihapus.',
  },
  'auth.logoutAll': {
    status: '204',
    description: 'Seluruh session user dicabut dan seluruh cookie auth dihapus.',
  },
  'auth.me': {
    status: '200',
    schema: 'AuthContextEnvelope',
    description: 'Auth context user saat ini.',
  },
  'auth.updateProfile': {
    status: '200',
    schema: 'UserEnvelope',
    description: 'Profil user yang diperbarui.',
  },
  'auth.changePassword': {
    status: '204',
    description:
      'Password diubah; session lain dicabut dan session saat ini dirotasi dengan cookie refresh baru.',
  },
  'health.check': {
    status: '200',
    schema: 'HealthEnvelope',
    description: 'Aplikasi dan database sehat.',
  },
  'products.list': {
    status: '200',
    schema: 'ProductListEnvelope',
    description: 'Daftar produk terpaginasikan.',
  },
  'products.show': {
    status: '200',
    schema: 'ProductEnvelope',
    description: 'Detail produk.',
  },
  'products.create': {
    status: '201',
    schema: 'ProductEnvelope',
    description: 'Produk dibuat.',
  },
  'products.update': {
    status: '200',
    schema: 'ProductEnvelope',
    description: 'Produk diperbarui.',
  },
  'products.delete': {
    status: '204',
    description: 'Produk dihapus permanen.',
  },
  'products.bulkDelete': {
    status: '200',
    schema: 'BulkDeleteEnvelope',
    description: 'Produk dihapus permanen; data.deleted berisi jumlah yang benar-benar dihapus.',
  },
  'users.list': {
    status: '200',
    schema: 'UserListEnvelope',
    description: 'Daftar user terpaginasikan.',
  },
  'users.show': {
    status: '200',
    schema: 'UserDetailEnvelope',
    description: 'Detail user beserta role dan permission.',
  },
  'users.create': {
    status: '201',
    schema: 'UserDetailEnvelope',
    description: 'User dibuat.',
  },
  'users.update': {
    status: '200',
    schema: 'UserDetailEnvelope',
    description: 'User diperbarui.',
  },
  'users.delete': {
    status: '204',
    description: 'User dihapus permanen; session dan assignment ikut dicabut.',
  },
  'users.bulkDelete': {
    status: '200',
    schema: 'BulkDeleteEnvelope',
    description: 'User dihapus permanen; data.deleted berisi jumlah yang benar-benar dihapus.',
  },
  'roles.list': {
    status: '200',
    schema: 'RoleListEnvelope',
    description: 'Daftar role terpaginasikan.',
  },
  'roles.show': {
    status: '200',
    schema: 'RoleDetailEnvelope',
    description: 'Detail role beserta permission.',
  },
  'roles.create': {
    status: '201',
    schema: 'RoleEnvelope',
    description: 'Role dibuat.',
  },
  'roles.update': {
    status: '200',
    schema: 'RoleEnvelope',
    description: 'Role diperbarui.',
  },
  'roles.delete': {
    status: '204',
    description: 'Role dihapus permanen.',
  },
  'roles.bulkDelete': {
    status: '200',
    schema: 'BulkDeleteEnvelope',
    description: 'Role dihapus permanen; data.deleted berisi jumlah yang benar-benar dihapus.',
  },
  'permissions.list': {
    status: '200',
    schema: 'PermissionListEnvelope',
    description: 'Daftar permission terpaginasikan.',
  },
  'permissions.create': {
    status: '201',
    schema: 'PermissionEnvelope',
    description: 'Permission dibuat.',
  },
  'permissions.update': {
    status: '200',
    schema: 'PermissionEnvelope',
    description: 'Permission diperbarui.',
  },
  'permissions.delete': {
    status: '204',
    description: 'Permission dihapus permanen.',
  },
  'permissions.bulkDelete': {
    status: '200',
    schema: 'BulkDeleteEnvelope',
    description:
      'Permission dihapus permanen; data.deleted berisi jumlah yang benar-benar dihapus.',
  },
  'rolePermissions.list': {
    status: '200',
    schema: 'RolePermissionListEnvelope',
    description: 'Daftar role beserta permission ID tanpa pagination.',
  },
  'rolePermissions.update': {
    status: '200',
    schema: 'RolePermissionDetailEnvelope',
    description: 'Permission role diganti secara penuh.',
  },
  'userAccess.list': {
    status: '200',
    schema: 'UserAccessListEnvelope',
    description: 'Daftar user access terpaginasikan.',
  },
  'userAccess.update': {
    status: '200',
    schema: 'UserAccessEnvelope',
    description: 'Role dan direct permission user diganti secara penuh.',
  },
  'menus.tree': {
    status: '200',
    schema: 'MenuTreeEnvelope',
    description: 'Tree menu terurut.',
  },
  'menus.create': {
    status: '201',
    schema: 'MenuNodeEnvelope',
    description: 'Menu dibuat.',
  },
  'menus.update': {
    status: '200',
    schema: 'MenuNodeEnvelope',
    description: 'Menu diperbarui.',
  },
  'menus.delete': {
    status: '204',
    description: 'Menu dan seluruh descendant-nya dihapus permanen.',
  },
  'menus.bulkDelete': {
    status: '200',
    schema: 'BulkDeleteEnvelope',
    description:
      'Menu dan subtree-nya dihapus permanen; data.deleted berisi jumlah baris yang terhapus.',
  },
  'menus.reorder': {
    status: '204',
    description: 'Urutan sibling diperbarui.',
  },
  'dashboard.summary': {
    status: '200',
    schema: 'DashboardSummaryEnvelope',
    description: 'Ringkasan jumlah data dashboard.',
  },
};

const PUBLIC_OPERATIONS = new Set(['auth.csrf', 'health.check']);
const CSRF_ONLY_OPERATIONS = new Set(['auth.login']);
const REFRESH_OPERATIONS = new Set(['auth.refresh', 'auth.logout']);

function errorResponse(description: string): ResponseObject {
  return {
    description,
    content: {
      'application/json': {
        schema: { $ref: getSchemaPath(ErrorResponse) },
      },
    },
  };
}

function isReference(value: ParameterObject | ReferenceObject): value is ReferenceObject {
  return '$ref' in value;
}

function hasHeader(parameters: (ParameterObject | ReferenceObject)[], name: string): boolean {
  return parameters.some(
    (parameter) => !isReference(parameter) && parameter.in === 'header' && parameter.name === name,
  );
}

function isMutating(method: string): boolean {
  return method === 'post' || method === 'put' || method === 'patch' || method === 'delete';
}

function securityFor(
  operationId: string | undefined,
  method: string,
): SecurityRequirementObject[] {
  if (!operationId || PUBLIC_OPERATIONS.has(operationId)) return [];
  if (CSRF_ONLY_OPERATIONS.has(operationId)) return [{ csrf: [] }];
  if (REFRESH_OPERATIONS.has(operationId)) {
    return [{ refresh_token: [], csrf: [] }];
  }
  if (isMutating(method)) return [{ access_token: [], csrf: [] }];
  return [{ access_token: [] }];
}

const PAGINATION_META = {
  current_page: 1,
  last_page: 10,
  per_page: 10,
  total: 100,
};

const FIRST_PAGE_META = {
  current_page: 1,
  last_page: 1,
  per_page: 10,
  total: 1,
};

const USER_EXAMPLE = {
  id: 1,
  name: 'Super Admin',
  username: 'superadmin',
  email: 'superadmin@example.com',
  phone: null,
  address: null,
  is_active: true,
  last_login_at: '2026-01-01T00:00:00.000Z',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const USER_DETAIL_EXAMPLE = {
  ...USER_EXAMPLE,
  roles: [{ id: 1, code: 'super-admin', name: 'Super Admin' }],
  direct_permissions: [],
  effective_permissions: ['dashboard.view', 'master.products.view'],
};

const ROLE_EXAMPLE = {
  id: 2,
  code: 'admin',
  name: 'Admin',
  description: 'Administrator operasional',
  is_active: true,
  is_super_admin: false,
  permissions_count: 10,
  users_count: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const ROLE_DETAIL_EXAMPLE = {
  ...ROLE_EXAMPLE,
  permissions: [{ id: 1, code: 'dashboard.view', name: 'Melihat dashboard' }],
};

const ROLE_PERMISSION_EXAMPLE = {
  id: 2,
  code: 'admin',
  name: 'Admin',
  is_active: true,
  is_super_admin: false,
  permission_ids: [1, 2],
  permissions_count: 2,
  users_count: 1,
};

const ROLE_PERMISSION_DETAIL_EXAMPLE = {
  ...ROLE_EXAMPLE,
  permission_ids: [1, 2],
  permissions_count: 2,
  users_count: 1,
};

const PERMISSION_EXAMPLE = {
  id: 1,
  code: 'dashboard.view',
  name: 'Melihat dashboard',
  group_name: 'dashboard',
  description: 'Akses halaman dashboard',
  is_active: true,
  roles_count: 3,
  users_count: 0,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const PRODUCT_EXAMPLE = {
  id: 1,
  code: 'PRD-001',
  name: 'Indomie Goreng',
  brand: 'Indofood',
  category: 'Makanan Instan',
  unit: 'pcs',
  description: 'Produk contoh PRD-001',
  price: 3500,
  stock: 100,
  is_active: true,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const MENU_EXAMPLE = {
  id: 1,
  code: 'dashboard',
  name: 'Dashboard',
  url: '/dashboard',
  icon: 'LayoutDashboard',
  parent_id: null,
  sort_order: 1,
  permission_id: 1,
  permission_code: 'dashboard.view',
  is_active: true,
  children: [],
};

const USER_ACCESS_EXAMPLE = {
  id: 2,
  name: 'Admin',
  username: 'admin',
  email: 'admin@example.com',
  is_active: true,
  roles: [{ id: 2, code: 'admin', name: 'Admin' }],
  direct_permission_ids: [],
  effective_permissions: ['dashboard.view'],
};

const AUTH_CONTEXT_EXAMPLE = {
  user: USER_EXAMPLE,
  permissions: ['dashboard.view', 'master.products.view'],
  menus: [MENU_EXAMPLE],
};

const DASHBOARD_SUMMARY_EXAMPLE = {
  products: { total: 100, active: 90 },
  users: { total: 3, active: 3 },
  roles: { total: 3 },
  permissions: { total: 25 },
  menus: { total: 8 },
};

const BULK_DELETE_EXAMPLE = { deleted: 3 };

function successExample(
  message: string,
  data: unknown,
  meta?: unknown,
): Record<string, unknown> {
  return {
    success: true,
    message,
    data,
    ...(meta === undefined ? {} : { meta }),
  };
}

const SUCCESS_EXAMPLES: Record<string, unknown> = {
  'auth.csrf': successExample('OK', {
    token: 'csrf-token-example',
    expires_at: '2026-01-08T00:00:00.000Z',
  }),
  'auth.login': successExample('Login berhasil.', AUTH_CONTEXT_EXAMPLE),
  'auth.refresh': successExample('Token diperbarui.', AUTH_CONTEXT_EXAMPLE),
  'auth.me': successExample('OK', AUTH_CONTEXT_EXAMPLE),
  'auth.updateProfile': successExample('Profil diperbarui.', USER_EXAMPLE),
  'health.check': successExample('OK', { status: 'ok' }),
  'products.list': successExample('OK', [PRODUCT_EXAMPLE], PAGINATION_META),
  'products.show': successExample('OK', PRODUCT_EXAMPLE),
  'products.create': successExample('Data berhasil dibuat.', PRODUCT_EXAMPLE),
  'products.update': successExample('OK', PRODUCT_EXAMPLE),
  'products.bulkDelete': successExample('Produk berhasil dihapus.', BULK_DELETE_EXAMPLE),
  'users.list': successExample('OK', [USER_EXAMPLE], FIRST_PAGE_META),
  'users.show': successExample('OK', USER_DETAIL_EXAMPLE),
  'users.create': successExample('Data berhasil dibuat.', USER_DETAIL_EXAMPLE),
  'users.update': successExample('OK', USER_DETAIL_EXAMPLE),
  'users.bulkDelete': successExample('User berhasil dihapus.', BULK_DELETE_EXAMPLE),
  'roles.list': successExample('OK', [ROLE_EXAMPLE], FIRST_PAGE_META),
  'roles.show': successExample('OK', ROLE_DETAIL_EXAMPLE),
  'roles.create': successExample('Data berhasil dibuat.', ROLE_EXAMPLE),
  'roles.update': successExample('OK', ROLE_EXAMPLE),
  'roles.bulkDelete': successExample('Role berhasil dihapus.', BULK_DELETE_EXAMPLE),
  'permissions.list': successExample('OK', [PERMISSION_EXAMPLE], {
    current_page: 1,
    last_page: 3,
    per_page: 10,
    total: 25,
  }),
  'permissions.create': successExample('Data berhasil dibuat.', PERMISSION_EXAMPLE),
  'permissions.update': successExample('OK', PERMISSION_EXAMPLE),
  'permissions.bulkDelete': successExample('Permission berhasil dihapus.', BULK_DELETE_EXAMPLE),
  'rolePermissions.list': successExample('OK', [ROLE_PERMISSION_EXAMPLE]),
  'rolePermissions.update': successExample(
    'Permission role diperbarui.',
    ROLE_PERMISSION_DETAIL_EXAMPLE,
  ),
  'userAccess.list': successExample('OK', [USER_ACCESS_EXAMPLE], FIRST_PAGE_META),
  'userAccess.update': successExample('Akses user diperbarui.', USER_ACCESS_EXAMPLE),
  'menus.tree': successExample('OK', [MENU_EXAMPLE]),
  'menus.create': successExample('Data berhasil dibuat.', MENU_EXAMPLE),
  'menus.update': successExample('OK', MENU_EXAMPLE),
  'menus.bulkDelete': successExample('Menu berhasil dihapus.', BULK_DELETE_EXAMPLE),
  'dashboard.summary': successExample('OK', DASHBOARD_SUMMARY_EXAMPLE),
};

function applySuccessDocumentation(operation: OperationObject): void {
  const operationId = operation.operationId;
  if (!operationId) return;

  const documentation = SUCCESS_RESPONSES[operationId];
  if (!documentation) return;

  const existing = operation.responses?.[documentation.status];
  const response: ResponseObject =
    existing && !('$ref' in existing) ? existing : { description: documentation.description };
  response.description = documentation.description;

  if (documentation.status === '204' || !documentation.schema) {
    delete response.content;
    operation.responses![documentation.status] = response;
    return;
  }

  const example = SUCCESS_EXAMPLES[operationId];
  response.content = {
    'application/json': {
      schema: { $ref: `#/components/schemas/${documentation.schema}` },
      ...(example === undefined ? {} : { example }),
    },
  };
  operation.responses![documentation.status] = response;
}

/**
 * Swagger still emits the legacy OpenAPI 3.0 `nullable` keyword for DTOs that
 * accept `null`. OpenAPI 3.1 schemas are JSON Schema, where nullability is a
 * type union, so normalize those nodes before writing the document.
 */
function normalizeNullableSchemas(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) normalizeNullableSchemas(item);
    return;
  }
  if (!node || typeof node !== 'object') return;

  const schema = node as Record<string, unknown>;
  if (schema.nullable === true) {
    delete schema.nullable;
    if (typeof schema.type === 'string') {
      schema.type = [schema.type, 'null'];
    } else if (Array.isArray(schema.type)) {
      if (!schema.type.includes('null')) schema.type = [...schema.type, 'null'];
    } else {
      const base = { ...schema };
      schema.anyOf = [base, { type: 'null' }];
    }
  }

  for (const value of Object.values(schema)) {
    normalizeNullableSchemas(value);
  }
}

/**
 * Adds cross-cutting documentation required by API-CONTRACT §20.2:
 * success envelopes, pagination meta, error envelope, per-operation security,
 * CSRF/requested-with headers, examples, and accurate health responses.
 */
export function enrichOpenApiDocument(document: OpenAPIObject): OpenAPIObject {
  document.components ??= {};
  document.components.schemas ??= {};

  for (const [name, schema] of Object.entries(RESPONSE_SCHEMAS)) {
    document.components.schemas[name] ??= schema;
  }
  for (const name of REQUEST_DTO_SCHEMAS) {
    const schema = document.components.schemas[name];
    if (schema && !('$ref' in schema)) {
      schema.additionalProperties = false;
    }
  }

  for (const pathItem of Object.values(document.paths)) {
    if (!pathItem) continue;

    for (const method of MUTATING_METHODS) {
      const operation = pathItem[method] as OperationObject | undefined;
      if (!operation) continue;

      operation.parameters ??= [];
      if (!hasHeader(operation.parameters, 'X-Requested-With')) {
        operation.parameters.push({
          name: 'X-Requested-With',
          in: 'header',
          required: true,
          description: 'Wajib bernilai XMLHttpRequest pada semua mutasi.',
          schema: { type: 'string', enum: ['XMLHttpRequest'] },
        });
      }
      if (!hasHeader(operation.parameters, 'X-CSRF-Token')) {
        operation.parameters.push({
          name: 'X-CSRF-Token',
          in: 'header',
          required: true,
          description: 'Nilai yang sama dengan cookie csrf_token (double-submit).',
          schema: { type: 'string' },
        });
      }
    }

    for (const method of ALL_METHODS) {
      const operation = pathItem[method] as OperationObject | undefined;
      if (!operation) continue;

      operation.responses ??= {};
      operation.security = securityFor(operation.operationId, method);
      applySuccessDocumentation(operation);

      if (operation.operationId === 'health.check') {
        for (const status of GENERIC_ERROR_STATUSES) {
          delete operation.responses[status];
        }
        operation.responses['503'] = errorResponse(ERROR_DESCRIPTIONS['503']);
        continue;
      }

      for (const status of GENERIC_ERROR_STATUSES) {
        if (!operation.responses[status]) {
          operation.responses[status] = errorResponse(ERROR_DESCRIPTIONS[status]);
        }
      }
      for (const status of OPERATION_ERROR_STATUSES[operation.operationId ?? ''] ?? []) {
        if (!operation.responses[status]) {
          operation.responses[status] = errorResponse(ERROR_DESCRIPTIONS[status]);
        }
      }
    }
  }

  normalizeNullableSchemas(document.components.schemas);

  return document;
}
