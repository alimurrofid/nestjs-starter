# AGENTS.md — Backend

## Project context

This repository is the **NestJS API** for a two-repo starter. The frontend is `../shadcn-vue-starter`.

- `../API-CONTRACT.md` is the source of truth for HTTP behavior.
- `../PRD-BACKEND-NEST.md` is the implementation plan.
- `../PRD-FRONTEND.md` explains how the frontend consumes this API.
- `openapi.json` (later at `contract/openapi.json`) is the machine-readable contract.

Do not change API behavior without updating the contract and OpenAPI document.

## Read before coding

1. `../API-CONTRACT.md`
2. `../PRD-BACKEND-NEST.md`
3. This file
4. The relevant module and its tests
5. `.agents/skills/nestjs-api/SKILL.md`

## Non-negotiable rules

- Use **pnpm** only. Do not add `package-lock.json`, `yarn.lock`, or run npm/yarn.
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

- NestJS 12, Node.js 22+, TypeScript 6, `NodeNext`.
- PostgreSQL 16/17.
- Drizzle ORM + Drizzle Kit.
- `class-validator` + `class-transformer` for DTOs; Zod for env/filter JSON.
- `@nestjs/swagger` for OpenAPI.
- Argon2id for passwords.
- Vitest 4, Supertest, Testcontainers for PostgreSQL.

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
pnpm install
pnpm start:dev
pnpm start:prod
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm test:watch
pnpm test:cov
pnpm test:e2e
pnpm format
```

Database and contract scripts:

```bash
pnpm db:generate
pnpm db:migrate
pnpm db:migrate:fresh
pnpm db:migrate:fresh:seed
pnpm db:seed
pnpm openapi:export
```

Run at minimum before finishing a non-trivial change:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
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

- Base path: `/api/v1`.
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
    "request_id": "..."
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
- Contract tests against `openapi.json`.
- Add/adjust tests for every behavior change.
- Do not mock the database when the behavior depends on PostgreSQL constraints or transactions.
- Tests must not depend on execution order or shared mutable rows.

## Agent workflow

1. **Understand**: read the contract, PRD, existing module, and tests.
2. **Plan**: list files to change and behavior to verify. Keep the change small.
3. **Implement**: follow existing patterns; add migrations and DTOs together.
4. **Verify**: run the smallest relevant test first, then lint/typecheck/test/build.
5. **Document**: update README, contract, OpenAPI, or AGENTS if behavior changed.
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
- Using `npm`/`yarn` lockfiles.

## Skill

Read `.agents/skills/nestjs-api/SKILL.md` for the step-by-step backend workflow and file map.

Read `.agents/skills/conventional-commit/SKILL.md` before staging or committing changes. Never commit without explicit user approval; group changes into atomic Conventional Commits.

## Done criteria

A task is done when:

- Behavior matches `API-CONTRACT.md`.
- Tests cover the change.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` pass.
- OpenAPI is updated if the API changed.
- No secret or generated local file is staged.
