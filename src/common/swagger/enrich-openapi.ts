import type {
  OpenAPIObject,
  OperationObject,
  ParameterObject,
  ReferenceObject,
  ResponseObject,
} from '@nestjs/swagger';
import { getSchemaPath } from '@nestjs/swagger';
import { ErrorResponse } from './openapi.models.js';

const MUTATING_METHODS = ['post', 'put', 'patch', 'delete'] as const;
const ALL_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

const ERROR_DESCRIPTIONS: Record<string, string> = {
  '401': 'Belum terautentikasi atau sesi tidak valid.',
  '403': 'Tidak punya permission, CSRF tidak valid, atau aturan bisnis menolak.',
  '422': 'Validasi request gagal.',
  '429': 'Terlalu banyak request (rate limit / lockout).',
  '500': 'Kesalahan internal server (pesan generik, tanpa stack trace).',
};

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

const SUCCESS_EXAMPLES: Record<string, unknown> = {
  'auth.login': {
    success: true,
    message: 'Login berhasil.',
    data: {
      user: {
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
      },
      permissions: ['dashboard.view', 'master.products.view'],
      menus: [
        {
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
        },
      ],
    },
  },
  'auth.me': {
    success: true,
    message: 'OK',
    data: {
      user: {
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
      },
      permissions: ['dashboard.view'],
      menus: [],
    },
  },
  'products.list': {
    success: true,
    message: 'OK',
    data: [
      {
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
      },
    ],
    meta: { current_page: 1, last_page: 10, per_page: 10, total: 100 },
  },
  'users.list': {
    success: true,
    message: 'OK',
    data: [
      {
        id: 2,
        name: 'Admin',
        username: 'admin',
        email: 'admin@example.com',
        phone: null,
        address: null,
        is_active: true,
        last_login_at: null,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    meta: { current_page: 1, last_page: 1, per_page: 10, total: 1 },
  },
  'roles.list': {
    success: true,
    message: 'OK',
    data: [
      {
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
      },
    ],
    meta: { current_page: 1, last_page: 1, per_page: 10, total: 1 },
  },
  'permissions.list': {
    success: true,
    message: 'OK',
    data: [
      {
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
      },
    ],
    meta: { current_page: 1, last_page: 3, per_page: 10, total: 24 },
  },
  'userAccess.list': {
    success: true,
    message: 'OK',
    data: [
      {
        id: 2,
        name: 'Admin',
        username: 'admin',
        email: 'admin@example.com',
        phone: null,
        address: null,
        is_active: true,
        last_login_at: null,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
        roles: [{ id: 2, code: 'admin', name: 'Admin' }],
        direct_permission_ids: [],
        effective_permissions: ['dashboard.view'],
      },
    ],
    meta: { current_page: 1, last_page: 1, per_page: 10, total: 1 },
  },
  'rolePermissions.list': {
    success: true,
    message: 'OK',
    data: [
      {
        id: 2,
        code: 'admin',
        name: 'Admin',
        is_active: true,
        is_super_admin: false,
        permission_ids: [1, 2],
        permissions_count: 2,
        users_count: 1,
      },
    ],
  },
  'menus.tree': {
    success: true,
    message: 'OK',
    data: [
      {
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
      },
    ],
  },
  'dashboard.summary': {
    success: true,
    message: 'Ringkasan dashboard.',
    data: {
      products: { total: 100, active: 90 },
      users: { total: 3, active: 3 },
      roles: { total: 3 },
      permissions: { total: 24 },
      menus: { total: 8 },
    },
  },
};

function applyExamples(operation: OperationObject): void {
  const example = operation.operationId ? SUCCESS_EXAMPLES[operation.operationId] : undefined;
  if (example === undefined) return;

  const successKey = operation.responses?.['200']
    ? '200'
    : operation.responses?.['201']
      ? '201'
      : null;
  if (!successKey) return;

  const response = operation.responses[successKey] as ResponseObject | ReferenceObject;
  if ('$ref' in response) return;

  response.content ??= {};
  response.content['application/json'] ??= { schema: { type: 'object' } };
  const media = response.content['application/json'];
  if (media && !('$ref' in media)) {
    media.example = example;
  }
}

/**
 * Adds cross-cutting documentation required by API-CONTRACT §20.2:
 * error envelope, pagination meta, CSRF/requested-with headers, and examples.
 */
export function enrichOpenApiDocument(document: OpenAPIObject): OpenAPIObject {
  document.components ??= {};
  document.components.schemas ??= {};

  for (const pathItem of Object.values(document.paths)) {
    if (!pathItem) continue;

    for (const method of MUTATING_METHODS) {
      const operation = pathItem[method] as OperationObject | undefined;
      if (operation) {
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
        operation.security = [{ access_token: [] }, { csrf: [] }];
      }
    }

    for (const method of ALL_METHODS) {
      const operation = pathItem[method] as OperationObject | undefined;
      if (!operation) continue;
      operation.responses ??= {};
      for (const [status, description] of Object.entries(ERROR_DESCRIPTIONS)) {
        if (!operation.responses[status]) {
          operation.responses[status] = errorResponse(description);
        }
      }
      applyExamples(operation);
    }
  }

  return document;
}
