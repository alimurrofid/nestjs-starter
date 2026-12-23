---
name: nestjs-api
description: Implement and maintain the NestJS 12 + Drizzle + PostgreSQL API for this starter. Use for backend modules, auth/session, RBAC, menu tree, CRUD, migrations, seeders, OpenAPI, contract tests, and security hardening.
license: MIT
metadata:
  repository: starter/nestjs-starter
  package-manager: npm
  framework: nestjs
  language: typescript
  database: postgresql
---

# NestJS API skill

## Purpose

Build and maintain the NestJS 12 + Drizzle + PostgreSQL backend API matching `contract/openapi.json`.

## Read order

1. `AGENTS.md`
2. Existing module + tests
3. This skill and `references/endpoint-checklist.md`

## Vertical slice workflow

For each resource (products first, then users/roles/permissions/menus/access):

1. **Contract**: confirm path, permissions, request/response fields, status codes, errors.
2. **Schema**: add Drizzle table/index/constraint and migration.
3. **DTO & Mapper**: request DTO with `nestjs-zod` (`createZodDto` + `z.strictObject`); response Zod schema + `snake_case` mapper (`BusinessException` factories, shared `BulkDeleteDto`/`DataTableQueryDto`).
4. **Service**: Drizzle queries inside services, transactions, audit, conflict handling.
5. **Controller**: route, guard, `@ApiEndpoint` with Zod response/paginated schema, response message.
6. **Tests**: unit + integration + E2E for the slice.
7. **OpenAPI**: export (`npm run openapi:export`) and verify operation IDs/schemas (`npm run openapi:lint`, `npm run contract:test`).
8. **Docs**: update README only if behavior changed.

## File map

```text
src/
├── common/
│   ├── decorators/       # Public, RequirePermissions, CurrentUser
│   ├── filters/          # AllExceptionsFilter
│   ├── guards/           # JwtAuthGuard, PermissionsGuard, CsrfGuard
│   ├── interceptors/     # ResponseInterceptor
│   ├── query/            # DataTableQuery, filter parser
│   └── errors/           # BusinessException
├── config/
├── database/
│   ├── schema/
│   ├── migrations/
│   ├── seed/
│   └── views/
├── modules/
│   ├── auth/
│   ├── users/
│   ├── roles/
│   ├── permissions/
│   ├── menus/
│   ├── products/
│   ├── dashboard/
│   ├── access/
│   └── health/
├── app.module.ts
└── main.ts
```

## Auth checklist

- `GET /auth/csrf`: public, sets `csrf_token` cookie.
- `POST /auth/login`: CSRF, rate limit, Argon2id, generic error, session creation.
- `POST /auth/refresh`: rotation, reuse detection, revoke family.
- `POST /auth/logout`: revoke current session, clear cookies.
- `POST /auth/logout-all`: revoke all sessions.
- `GET /auth/me`: user + permissions + menus.
- `PATCH /auth/profile`: allowed fields only.
- `PUT /auth/password`: current password, revoke other sessions.
- Cookies: `access_token` (HttpOnly, `/`), `refresh_token` (HttpOnly, `/api/auth`), `csrf_token` (readable).
- Every mutation: `X-Requested-With` + `X-CSRF-Token`.

## RBAC checklist

- Effective permissions = active role permissions + active direct permissions.
- Super-admin bypasses checks.
- Permission cache TTL ≤ 60 seconds; invalidate on access changes.
- `@RequirePermissions(...)` uses all-of semantics.
- Menu tree (`user`): active menus, accessible permission or null, include ancestors, prune empty groups, sort. Admin mode (`includeInactive`) preserves empty groups for hierarchy management.
- Prevent menu cycles in service.
- Hard delete menu subtree.

## Database checklist

- No soft delete, no `deleted_at`/`deleted_by`.
- Audit `created_at/by`, `updated_at/by`.
- Unique indexes; case-insensitive username/email.
- `updated_at` trigger.
- Transactions for multi-table writes.
- `ON DELETE CASCADE` only for pivots/sessions.
- Role/permission in use → `409`.
- Last active super-admin → `409`.
- User delete revokes sessions.

## Data table checklist

- Accept `page`, `per_page`, `search`, `sort`, `dir`, `filters`.
- Allowlist sort/filter columns per resource.
- Escape `%`, `_`, `\` for `ILIKE`.
- Stable order with `id` tiebreaker.
- Return `current_page`, `last_page`, `per_page`, `total`.
- Invalid query → `422 VALIDATION_ERROR`.

## Error mapping

- `23505` unique → `409 CONFLICT`.
- `23503` FK → `409 CONFLICT`.
- `23514` check → `422 VALIDATION_ERROR`.
- `22P02` / `22007` / `22008` invalid input or datetime/range syntax → `422 VALIDATION_ERROR`.
- Unknown → `500 INTERNAL_ERROR`.

## Verification

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

For a new endpoint, also verify:

- success response envelope;
- validation errors;
- 401/403/404/409;
- pagination meta;
- OpenAPI schema;
- contract test.

## Output

Report:

- files changed;
- behavior implemented;
- commands run;
- contract/OpenAPI changes;
- tests added;
- remaining risk.
