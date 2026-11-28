import {
  ApiProperty,
  ApiPropertyOptional,
  type ReferenceObject,
  type SchemaObject,
} from '@nestjs/swagger';

export class PaginationMeta {
  @ApiProperty({ example: 1, description: 'Halaman saat ini.' })
  current_page!: number;

  @ApiProperty({ example: 10, description: 'Halaman terakhir (0 jika tidak ada data).' })
  last_page!: number;

  @ApiProperty({ example: 10 })
  per_page!: number;

  @ApiProperty({ example: 100 })
  total!: number;
}

export class ErrorResponse {
  @ApiProperty({ example: false })
  success!: boolean;

  @ApiProperty({ example: 'Validasi gagal.' })
  message!: string;

  @ApiProperty({
    example: 'VALIDATION_ERROR',
    enum: [
      'VALIDATION_ERROR',
      'UNAUTHENTICATED',
      'TOKEN_EXPIRED',
      'TOKEN_REVOKED',
      'FORBIDDEN',
      'CSRF_INVALID',
      'NOT_FOUND',
      'CONFLICT',
      'RATE_LIMITED',
      'INTERNAL_ERROR',
      'SERVICE_UNAVAILABLE',
    ],
  })
  code!: string;

  @ApiPropertyOptional({
    description: 'Detail error per field.',
    type: 'object',
    additionalProperties: { type: 'array', items: { type: 'string' } },
    example: { name: ['name harus berupa string'] },
  })
  errors?: Record<string, string[]>;

  @ApiProperty({ example: '7f3a0d1e-2b3e-4c5d-9e6f-8a9b0c1d2e3f' })
  request_id!: string;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  timestamp!: string;
}

function ref(name: string): ReferenceObject {
  return { $ref: `#/components/schemas/${name}` };
}

function nullableString(): SchemaObject {
  return { type: ['string', 'null'] };
}

function envelope(data: SchemaObject | ReferenceObject): SchemaObject {
  return {
    type: 'object',
    required: ['success', 'message', 'data'],
    properties: {
      success: { type: 'boolean', enum: [true] },
      message: { type: 'string' },
      data,
    },
  };
}

function paginatedEnvelope(item: ReferenceObject): SchemaObject {
  return {
    type: 'object',
    required: ['success', 'message', 'data', 'meta'],
    properties: {
      success: { type: 'boolean', enum: [true] },
      message: { type: 'string' },
      data: { type: 'array', items: item },
      meta: ref('PaginationMeta'),
    },
  };
}

const TIMESTAMP: SchemaObject = { type: 'string', format: 'date-time' };
const NULLABLE_TIMESTAMP: SchemaObject = {
  type: ['string', 'null'],
  format: 'date-time',
};
const ID: SchemaObject = { type: 'integer' };

const ROLE_BRIEF: SchemaObject = {
  type: 'object',
  required: ['m_roles_id', 'code', 'name'],
  properties: {
    m_roles_id: ID,
    code: { type: 'string' },
    name: { type: 'string' },
  },
};

const PERMISSION_BRIEF: SchemaObject = {
  type: 'object',
  required: ['m_permissions_id', 'code', 'name'],
  properties: {
    m_permissions_id: ID,
    code: { type: 'string' },
    name: { type: 'string' },
  },
};

const USER: SchemaObject = {
  type: 'object',
  required: [
    'm_users_id',
    'name',
    'username',
    'email',
    'phone',
    'address',
    'is_active',
    'last_login_at',
    'created_at',
    'updated_at',
  ],
  properties: {
    m_users_id: ID,
    name: { type: 'string' },
    username: { type: 'string' },
    email: nullableString(),
    phone: nullableString(),
    address: nullableString(),
    is_active: { type: 'boolean' },
    last_login_at: NULLABLE_TIMESTAMP,
    created_at: TIMESTAMP,
    updated_at: NULLABLE_TIMESTAMP,
  },
};

const USER_DETAIL: SchemaObject = {
  allOf: [
    ref('User'),
    {
      type: 'object',
      required: ['roles', 'direct_permissions', 'effective_permissions'],
      properties: {
        roles: { type: 'array', items: ref('RoleBrief') },
        direct_permissions: { type: 'array', items: ref('PermissionBrief') },
        effective_permissions: { type: 'array', items: { type: 'string' } },
      },
    },
  ],
};

const ROLE: SchemaObject = {
  type: 'object',
  required: [
    'm_roles_id',
    'code',
    'name',
    'description',
    'is_active',
    'is_super_admin',
    'permissions_count',
    'users_count',
    'created_at',
    'updated_at',
  ],
  properties: {
    m_roles_id: ID,
    code: { type: 'string' },
    name: { type: 'string' },
    description: nullableString(),
    is_active: { type: 'boolean' },
    is_super_admin: { type: 'boolean' },
    permissions_count: { type: 'integer' },
    users_count: { type: 'integer' },
    created_at: TIMESTAMP,
    updated_at: NULLABLE_TIMESTAMP,
  },
};

const ROLE_DETAIL: SchemaObject = {
  allOf: [
    ref('Role'),
    {
      type: 'object',
      required: ['permissions'],
      properties: {
        permissions: { type: 'array', items: ref('PermissionBrief') },
      },
    },
  ],
};

const PERMISSION: SchemaObject = {
  type: 'object',
  required: [
    'm_permissions_id',
    'code',
    'name',
    'group_name',
    'description',
    'is_active',
    'roles_count',
    'users_count',
    'created_at',
    'updated_at',
  ],
  properties: {
    m_permissions_id: ID,
    code: { type: 'string' },
    name: { type: 'string' },
    group_name: nullableString(),
    description: nullableString(),
    is_active: { type: 'boolean' },
    roles_count: { type: 'integer' },
    users_count: { type: 'integer' },
    created_at: TIMESTAMP,
    updated_at: NULLABLE_TIMESTAMP,
  },
};

const MENU_NODE: SchemaObject = {
  type: 'object',
  required: [
    'm_menus_id',
    'code',
    'name',
    'url',
    'icon',
    'parent_id',
    'sort_order',
    'permission_id',
    'permission_code',
    'is_active',
    'children',
  ],
  properties: {
    m_menus_id: ID,
    code: { type: 'string' },
    name: { type: 'string' },
    url: nullableString(),
    icon: nullableString(),
    parent_id: { type: ['integer', 'null'] },
    sort_order: { type: 'integer' },
    permission_id: { type: ['integer', 'null'] },
    permission_code: nullableString(),
    is_active: { type: 'boolean' },
    children: { type: 'array', items: ref('MenuNode') },
  },
};

const PRODUCT: SchemaObject = {
  type: 'object',
  required: [
    'm_products_id',
    'code',
    'name',
    'brand',
    'category',
    'unit',
    'description',
    'price',
    'stock',
    'is_active',
    'created_at',
    'updated_at',
  ],
  properties: {
    m_products_id: ID,
    code: { type: 'string' },
    name: { type: 'string' },
    brand: nullableString(),
    category: nullableString(),
    unit: nullableString(),
    description: nullableString(),
    price: { type: 'number' },
    stock: { type: 'integer' },
    is_active: { type: 'boolean' },
    created_at: TIMESTAMP,
    updated_at: NULLABLE_TIMESTAMP,
  },
};

const USER_ACCESS: SchemaObject = {
  type: 'object',
  required: [
    'm_users_id',
    'name',
    'username',
    'email',
    'is_active',
    'roles',
    'direct_permission_ids',
    'effective_permissions',
  ],
  properties: {
    m_users_id: ID,
    name: { type: 'string' },
    username: { type: 'string' },
    email: nullableString(),
    is_active: { type: 'boolean' },
    roles: { type: 'array', items: ref('RoleBrief') },
    direct_permission_ids: { type: 'array', items: ID },
    effective_permissions: { type: 'array', items: { type: 'string' } },
  },
};

const ROLE_PERMISSION_SUMMARY: SchemaObject = {
  type: 'object',
  required: [
    'm_roles_id',
    'code',
    'name',
    'is_active',
    'is_super_admin',
    'permission_ids',
    'permissions_count',
    'users_count',
  ],
  properties: {
    m_roles_id: ID,
    code: { type: 'string' },
    name: { type: 'string' },
    is_active: { type: 'boolean' },
    is_super_admin: { type: 'boolean' },
    permission_ids: { type: 'array', items: ID },
    permissions_count: { type: 'integer' },
    users_count: { type: 'integer' },
  },
};

const ROLE_PERMISSION_DETAIL: SchemaObject = {
  allOf: [
    ref('Role'),
    {
      type: 'object',
      required: ['permission_ids', 'permissions_count', 'users_count'],
      properties: {
        permission_ids: { type: 'array', items: ID },
        permissions_count: { type: 'integer' },
        users_count: { type: 'integer' },
      },
    },
  ],
};

const AUTH_CONTEXT: SchemaObject = {
  type: 'object',
  required: ['user', 'permissions', 'menus'],
  properties: {
    user: ref('User'),
    permissions: { type: 'array', items: { type: 'string' } },
    menus: { type: 'array', items: ref('MenuNode') },
  },
};

const CSRF_TOKEN: SchemaObject = {
  type: 'object',
  required: ['token', 'expires_at'],
  properties: {
    token: { type: 'string' },
    expires_at: TIMESTAMP,
  },
};

const DASHBOARD_SUMMARY: SchemaObject = {
  type: 'object',
  required: ['products', 'users', 'roles', 'permissions', 'menus'],
  properties: {
    products: {
      type: 'object',
      required: ['total', 'active'],
      properties: {
        total: { type: 'integer' },
        active: { type: 'integer' },
      },
    },
    users: {
      type: 'object',
      required: ['total', 'active'],
      properties: {
        total: { type: 'integer' },
        active: { type: 'integer' },
      },
    },
    roles: {
      type: 'object',
      required: ['total'],
      properties: { total: { type: 'integer' } },
    },
    permissions: {
      type: 'object',
      required: ['total'],
      properties: { total: { type: 'integer' } },
    },
    menus: {
      type: 'object',
      required: ['total'],
      properties: { total: { type: 'integer' } },
    },
  },
};

const BULK_DELETE_RESULT: SchemaObject = {
  type: 'object',
  required: ['deleted'],
  properties: {
    deleted: { type: 'integer', minimum: 0 },
  },
};

const HEALTH_STATUS: SchemaObject = {
  type: 'object',
  required: ['status'],
  properties: {
    status: { type: 'string', enum: ['ok'] },
  },
};

/**
 * Response data models and envelopes for OpenAPI 3.1. These are written as
 * JSON Schema objects because every response is `snake_case` and several fields
 * are genuinely nullable; the generator would otherwise emit the legacy
 * `nullable: true` keyword.
 */
export const RESPONSE_SCHEMAS: Record<string, SchemaObject> = {
  RoleBrief: ROLE_BRIEF,
  PermissionBrief: PERMISSION_BRIEF,
  User: USER,
  UserDetail: USER_DETAIL,
  Role: ROLE,
  RoleDetail: ROLE_DETAIL,
  Permission: PERMISSION,
  MenuNode: MENU_NODE,
  Product: PRODUCT,
  UserAccess: USER_ACCESS,
  RolePermissionSummary: ROLE_PERMISSION_SUMMARY,
  RolePermissionDetail: ROLE_PERMISSION_DETAIL,
  AuthContext: AUTH_CONTEXT,
  CsrfToken: CSRF_TOKEN,
  DashboardSummary: DASHBOARD_SUMMARY,
  BulkDeleteResult: BULK_DELETE_RESULT,
  HealthStatus: HEALTH_STATUS,

  CsrfEnvelope: envelope(ref('CsrfToken')),
  AuthContextEnvelope: envelope(ref('AuthContext')),
  UserEnvelope: envelope(ref('User')),
  UserDetailEnvelope: envelope(ref('UserDetail')),
  UserListEnvelope: paginatedEnvelope(ref('User')),
  ProductEnvelope: envelope(ref('Product')),
  ProductListEnvelope: paginatedEnvelope(ref('Product')),
  RoleEnvelope: envelope(ref('Role')),
  RoleDetailEnvelope: envelope(ref('RoleDetail')),
  RoleListEnvelope: paginatedEnvelope(ref('Role')),
  PermissionEnvelope: envelope(ref('Permission')),
  PermissionListEnvelope: paginatedEnvelope(ref('Permission')),
  RolePermissionListEnvelope: envelope({
    type: 'array',
    items: ref('RolePermissionSummary'),
  }),
  RolePermissionDetailEnvelope: envelope(ref('RolePermissionDetail')),
  UserAccessEnvelope: envelope(ref('UserAccess')),
  UserAccessListEnvelope: paginatedEnvelope(ref('UserAccess')),
  MenuNodeEnvelope: envelope(ref('MenuNode')),
  MenuTreeEnvelope: envelope({ type: 'array', items: ref('MenuNode') }),
  DashboardSummaryEnvelope: envelope(ref('DashboardSummary')),
  BulkDeleteEnvelope: envelope(ref('BulkDeleteResult')),
  HealthEnvelope: envelope(ref('HealthStatus')),
};
