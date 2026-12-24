# AGENTS.md — Backend

## Project context

This repository is the **NestJS API** backend starter. It is frontend-agnostic and supports:

- `../shadcn-react-starter` (React)
- `../shadcn-vue-starter` (Vue)
- `../shadcn-angular-starter` (Angular)

- `contract/openapi.json` is the machine-readable contract.

Do not change API behavior without updating `contract/openapi.json`.
Do not assume a single frontend framework in code, configuration, comments, or documentation.

## Read before coding

1. This file
2. The relevant module and its tests
3. `.agents/skills/nestjs-api/SKILL.md`

## Non-negotiable rules

- Use **npm** (v12+) only. Do not add `pnpm-lock.yaml`, `yarn.lock`, or run pnpm/yarn.
- Keep all code, comments, error messages, documentation, and configuration in **English**.
- The project is **ESM**. Relative imports end in `.js`; `__dirname` does not exist. Use `import.meta.dirname`.
- Tests use **Vitest** (`vi.fn()`), not Jest.
- Do not commit `.env`, tokens, passwords, or generated secrets.
- Do not add a dependency if a first-party NestJS package already solves the problem.
- Do not accept audit fields (`created_by`, `updated_by`), `id`, or `is_super_admin` from client DTOs.
- Do not add soft delete. `DELETE` is permanent. No `deleted_at`/`deleted_by`.
- Do not expose `password_hash`, refresh token hashes, or internal session fields.
- Do not return stack traces, SQL, or secrets in production errors.
- Do not weaken validation, CSRF, CORS, rate limiting, or cookie settings to make a test pass.

## Stack and runtime

- NestJS 12, Node.js 26+, npm 12+, TypeScript 6, `NodeNext`.
- PostgreSQL 19.
- Drizzle ORM + Drizzle Kit.
- `nestjs-zod` + Zod 4 for DTOs, response schemas, env, and filter JSON.
- `@nestjs/swagger` for OpenAPI 3.1.
- Argon2id for passwords.
- Vitest 5, Supertest, Testcontainers for PostgreSQL.

NestJS docs index: https://docs.nestjs.com/llms.txt

Check first-party packages before adding alternatives:

- Database: `@nestjs/drizzle`
- OpenAPI: `@nestjs/swagger`
- Auth/permissions: `@nestjs/authentication`, `@nestjs/authorization`
- Rate limit: `@nestjs/throttler`
- Config: `@nestjs/config`
- Health: `@nestjs/terminus`
- Logging: `nestjs-pino` if structured logging is needed

## Local environment

Database already exists on the local machine:

```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/nestjs_starter
```

Other local values are in `.env.example` and `.env`. Never commit `.env`.

Verify:

```bash
psql "postgresql://postgres:postgres@localhost:5432/nestjs_starter" -c "select 1;"
```

## Commands

```bash
npm install
npm run start:dev
npm run start:prod
npm run build
npm run typecheck
npm run lint
npm run format
npm run format:check
npm run knip
npm test
npm run test:unit
npm run test:watch
npm run test:coverage
npm run test:e2e
npm run test:integration
```

Database and contract scripts:

```bash
npm run db:generate
npm run db:migrate
npm run db:migrate:fresh
npm run db:migrate:fresh:seed
npm run db:seed
npm run openapi:export
npm run openapi:lint
npm run openapi:check
npm run contract:test
```

Run at minimum before finishing a non-trivial change:

```bash
npm run check     # fast gate: lint, format:check, typecheck, knip, test:unit
npm run verify    # full gate (pre-push): check + openapi:check + openapi:lint
```

## Architecture rules

- Modular monolith under `src/modules/<resource>`.
- Controller: HTTP only; no database queries.
- Service: business rules, transactions, authorization, audit.
- Repository: Drizzle queries and row mapping.
- DTO: validation only; no entity leakage.
- Mapper: explicit row/domain → API response in `snake_case`.
- Guard: authentication and coarse permission checks.
- Service: contextual rules (self-delete, last super-admin, role in use, menu cycle).

Do not put business logic in controllers, interceptors, or guards.

## Database rules

- Table naming: `m_` entity, `r_` relation, `v_` view, `fn_` function.
- IDs: `bigint generated always as identity`; sessions use `uuid`.
- Timestamps: `timestamptz`.
- Audit columns: `created_at`, `created_by`, `updated_at`, `updated_by` on all entity and pivot tables.
- No soft delete. Hard delete with business-rule checks.
- Unique constraints are real unique indexes. Username/email uniqueness is case-insensitive via `lower(...)`.
- `updated_at` is maintained by a database trigger.
- Migrations are forward-only and committed. Never use `drizzle-kit push` in production.
- Wrap multi-table writes in a transaction.
- Use parameter binding. Never interpolate user input into SQL.
- Pivot tables use set reconciliation (diff add/remove) in one transaction; preserve unchanged rows and their audit metadata.
- Deleting a user must revoke sessions and remove assignments.
- Deleting a menu must delete its entire subtree in one transaction.
- Do not delete a role/permission that is still assigned; return `409 CONFLICT`.
- Do not delete the last active super-admin.

## API and contract rules

- Base path: `/api` (no API versioning).
- JSON field names: `snake_case`.
- Success envelope:

  ```json
  { "success": true, "message": "...", "data": {}, "meta": {} }
  ```

- Error envelope:

  ```json
  {
    "success": false,
    "message": "...",
    "code": "VALIDATION_ERROR",
    "errors": { "field": ["message"] },
    "request_id": "...",
    "timestamp": "..."
  }
  ```

- Pagination meta: `current_page`, `last_page`, `per_page`, `total`.
- Query params: `page`, `per_page`, `search`, `sort`, `dir`, `filters`.
- Permission codes are stable. Do not rename them casually.
- Auth context returns `user`, `permissions`, and `menus`.
- Menu tree must be pruned by permission and include required ancestors.
- All mutations require CSRF and `X-Requested-With`.
- Cookie auth uses `access_token`, `refresh_token`, `csrf_token` as defined in the contract.

If the contract and code disagree, fix the code or update the contract deliberately. Do not silently diverge.

## Auth and security rules

- Argon2id only.
- Refresh tokens are opaque, hashed, rotated, and revocable.
- Reuse detection revokes the token family.
- Access token expiry: 15 minutes by default.
- Login errors must not reveal whether a username exists.
- Rate limit login and refresh.
- Lockout is temporary.
- Inactive/deleted users cannot use old tokens.
- Session validation must check the session row, not only JWT signature.
- Audit auth and access changes to `storage/logs/audit-YYYY-MM-DD.log` (JSON Lines, daily rotation) without logging secrets.
- Swagger must be protected or disabled in production.
- CORS uses an explicit allowlist with credentials.
- Cookie options must match environment (`Secure`, `SameSite`).

## Testing rules

- Unit tests for services, guards, token/CSRF logic, permission resolution, menu tree, and query builder.
- Integration tests with Testcontainers PostgreSQL for migrations, constraints, transactions, sessions, and menu subtree delete.
- E2E tests with a Supertest agent so cookies and CSRF headers persist.
- Contract tests against `contract/openapi.json`.
- Add/adjust tests for every behavior change.
- Do not mock the database when the behavior depends on PostgreSQL constraints or transactions.
- Tests must not depend on execution order or shared mutable rows.

## Agent workflow

1. **Understand**: read `contract/openapi.json`, the existing module, and tests.
2. **Plan**: list files to change and behavior to verify. Keep the change small.
3. **Implement**: follow existing patterns; add migrations and DTOs together.
4. **Verify**: run the smallest relevant test first, then lint/typecheck/test/build.
5. **Document**: update README, `contract/openapi.json`, or AGENTS if behavior changed.
6. **Report**: summarize files changed, commands run, and any remaining risk.

Do not make unrelated refactors or formatting changes. Do not rewrite working modules just to match personal style.

## Commit workflow

1. Read `.agents/skills/conventional-commit/SKILL.md`.
2. Run `git status --short`, `git diff --stat`, and inspect the diff.
3. Group changes into atomic Conventional Commits by responsibility.
4. Present the commit plan with exact files and messages.
5. Wait for explicit approval before staging or committing.
6. Stage specific files only; never use `git add .`.
7. Do not add AI attribution, `Co-Authored-By`, or generated-with trailers unless the user explicitly requests it.

Schema, migration, seed, OpenAPI, and contract changes that belong to one behavior change should stay in the same commit. Generated `dist`, coverage, `storage/logs`, `.env`, and local artifacts must never be staged.

## Prohibited shortcuts

- Disabling CSRF, CORS, validation, or permission checks to make tests pass.
- Returning entities directly instead of mappers.
- Using `any` to silence TypeScript.
- Writing raw SQL with interpolated user input.
- Adding soft delete back in.
- Adding endpoints without contract and tests.
- Committing `.env` or secrets.
- Using `pnpm`/`yarn` lockfiles.

## Skill

Read `.agents/skills/nestjs-api/SKILL.md` for the step-by-step backend workflow and file map.

Read `.agents/skills/conventional-commit/SKILL.md` before staging or committing changes. Never commit without explicit user approval; group changes into atomic Conventional Commits.

## Done criteria

A task is done when:

- Behavior matches `contract/openapi.json`.
- Tests cover the change.
- `npm run verify` passes (covers `lint`, `format:check`, `typecheck`, `knip`, `test:unit`, `openapi:check`, and `openapi:lint`).
- OpenAPI is updated if the API changed.
- No secret or generated local file is staged.
