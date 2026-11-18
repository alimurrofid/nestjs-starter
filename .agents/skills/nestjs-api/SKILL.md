---
name: nestjs-api
description: Implement and maintain the NestJS 12 + Drizzle + PostgreSQL API for this starter. Use for backend modules, auth/session, RBAC, menu tree, CRUD, migrations, seeders, OpenAPI, contract tests, and security hardening.
license: MIT
metadata:
  repository: starter/nestjs-starter
  package-manager: pnpm
  framework: nestjs
  language: typescript
  database: postgresql
---

# NestJS API skill

## Purpose

Build backend behavior that matches `../API-CONTRACT.md` and `../PRD-BACKEND-NEST.md` without coupling the frontend to NestJS internals.

## Read order

1. `../API-CONTRACT.md`
2. `../PRD-BACKEND-NEST.md`
3. `AGENTS.md`
4. Existing module + tests
5. This skill and `references/endpoint-checklist.md`

## Vertical slice workflow

For each resource (products first, then users/roles/permissions/menus/access):

1. **Contract**: confirm path, permissions, request/response fields, status codes, errors.
2. **Schema**: add Drizzle table/index/constraint and migration.
3. **DTO**: request DTO with `class-validator`; response type in `snake_case`.
4. **Repository**: Drizzle query + mapper; no business rules.
5. **Service**: rules, transactions, audit, conflict handling.
6. **Controller**: route, guard, Swagger decorators, response message.
7. **Tests**: unit + integration + E2E for the slice.
8. **OpenAPI**: export and verify operation IDs/schemas.
9. **Docs**: update README/contract only if behavior changed.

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
- Cookies: `access_token` (HttpOnly, `/`), `refresh_token` (HttpOnly, `/api/v1/auth`), `csrf_token` (readable).
- Every mutation: `X-Requested-With` + `X-CSRF-Token`.

## RBAC checklist

- Effective permissions = active role permissions + active direct permissions.
- Super-admin bypasses checks.
- Permission cache TTL ≤ 60 seconds; invalidate on access changes.
- `@RequirePermissions(...)` uses all-of semantics.
- Menu tree: active menus, accessible permission or null, include ancestors, prune empty groups, sort.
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
- `22P02` invalid input → `422 VALIDATION_ERROR`.
- Unknown → `500 INTERNAL_ERROR`.

## Verification

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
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
