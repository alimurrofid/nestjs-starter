<div align="center">
  <img src="https://nestjs.com/img/logo-small.svg" alt="NestJS Starter Logo" width="112" />
  <h1>NestJS Starter</h1>
  <p><i>Modular-monolith backend API starter built with NestJS 12, TypeScript, Drizzle ORM, PostgreSQL, and OpenAPI — designed to pair with shadcn-vue-starter.</i></p>

  <!-- Badges -->
  <p>
    <img src="https://img.shields.io/badge/NestJS-E0234E?style=for-the-badge&logo=nestjs&logoColor=white" alt="NestJS" />
    <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/PostgreSQL-316192?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL" />
    <img src="https://img.shields.io/badge/Drizzle_ORM-C5F74F?style=for-the-badge&logo=drizzle&logoColor=18181B" alt="Drizzle ORM" />
    <img src="https://img.shields.io/badge/Docker-2CA5E0?style=for-the-badge&logo=docker&logoColor=white" alt="Docker" />
    <img src="https://img.shields.io/badge/OpenAPI-6BA539?style=for-the-badge&logo=openapiinitiative&logoColor=white" alt="OpenAPI" />
    <img src="https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest" />
  </p>
</div>

---

## Overview

NestJS Starter is a modular-monolith backend API foundation built with NestJS 12 (ESM), TypeScript, Drizzle ORM, and PostgreSQL.
It provides cookie-based authentication with CSRF protection, server-enforced RBAC, dynamic menu trees, file-based audit logging, and an OpenAPI 3.1 contract exported for the [shadcn-vue-starter](https://github.com/alimurrofid/shadcn-vue-starter) frontend.

## What's included

- **Authentication** — HttpOnly cookie sessions, signed CSRF double-submit tokens, idempotent logout, and Argon2id password hashing.
- **Access control** — Server-enforced RBAC with roles, permissions, role permissions, and direct user permissions.
- **Navigation** — Dynamic hierarchical menu tree endpoints filtered by user permissions.
- **CRUD modules** — Auth, users, roles, permissions, menus, products, access, dashboard, and health check.
- **Data integrity** — Transactional multi-table mutations, permanent deletes, and server-managed `created_by` / `updated_by` audit fields.
- **API contract** — Automated OpenAPI 3.1 export (`contract/openapi.json`), Swagger UI (`/api/docs`), and static/Schemathesis contract tests.
- **Audit logging** — Daily rotated JSON Lines logs (`storage/logs/audit-YYYY-MM-DD.log`) with sensitive-field redaction.
- **Testing & Docker** — Vitest unit/e2e/integration suites (with Testcontainers) and multi-stage Docker Compose setup.

## Tech stack

| Area            | Technology                                        |
| --------------- | ------------------------------------------------- |
| Framework       | NestJS 12 (ESM), TypeScript 6 (`NodeNext`)        |
| Database        | PostgreSQL 16, Drizzle ORM, Drizzle Kit           |
| Auth & Security | JWT, Argon2id, Helmet, Throttler, CSRF            |
| Validation      | Zod 4, `nestjs-zod`                               |
| API Docs        | `@nestjs/swagger` + `nestjs-zod` (OpenAPI 3.1)    |
| Testing         | Vitest 5, Supertest, Testcontainers, Schemathesis |
| Tooling         | Oxlint, Prettier, pnpm 12                         |

## Getting started

### Prerequisites

- Node.js `>= 22`
- pnpm `>= 12`
- PostgreSQL `16` or `17`
- Docker (optional, for `docker compose` and Testcontainers integration tests)

### Database setup

Make sure PostgreSQL is running and create the local database if it does not exist yet:

```bash
psql -U postgres -c "CREATE DATABASE nestjs_starter;"
```

Verify the connection:

```bash
psql "postgresql://postgres:postgres@localhost:5432/nestjs_starter" -c "select current_database(), current_user;"
```

> These credentials are for local development only. Never use `postgres/postgres` in production.

### Installation

```bash
git clone https://github.com/alimurrofid/nestjs-starter.git
cd nestjs-starter

pnpm install
cp .env.example .env

pnpm db:migrate
pnpm db:seed
pnpm start:dev
```

- API base URL: `http://localhost:3000/api/v1`
- Swagger UI: `http://localhost:3000/api/docs`

> Seeded users use `password` as their initial password. Change it after the first login.

### Configuration

Update `.env` as needed:

| Variable                   | Default (local)                                                | Description                                  |
| -------------------------- | -------------------------------------------------------------- | -------------------------------------------- |
| `NODE_ENV`                 | `development`                                                  | Application environment                      |
| `PORT`                     | `3000`                                                         | HTTP server port                             |
| `CORS_ORIGINS`             | `http://localhost:5173`                                        | Comma-separated CORS allowlist               |
| `DATABASE_URL`             | `postgresql://postgres:postgres@localhost:5432/nestjs_starter` | PostgreSQL connection string                 |
| `DATABASE_SSL`             | `false`                                                        | Wajib `true` di production                    |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | `true`                                                | Verifikasi sertifikat TLS database           |
| `DATABASE_POOL_MAX`        | `10`                                                           | Maksimum koneksi pool                        |
| `DATABASE_CONNECTION_TIMEOUT_MS` | `5000`                                                   | Timeout membuka koneksi                      |
| `DATABASE_QUERY_TIMEOUT_MS` | `15000`                                                       | Timeout query di sisi client                 |
| `DATABASE_STATEMENT_TIMEOUT_MS` | `15000`                                                   | Timeout statement di PostgreSQL              |
| `JWT_ACCESS_SECRET`        | —                                                              | Minimum 32 bytes; generate randomly          |
| `CSRF_SECRET`              | —                                                              | Minimum 32 bytes; generate randomly          |
| `ACCESS_TOKEN_TTL`         | `15m`                                                          | Access token lifetime                        |
| `REFRESH_TOKEN_TTL`        | `7d`                                                           | Refresh token lifetime                       |
| `REFRESH_TOKEN_REMEMBER_TTL` | `30d`                                                        | Refresh lifetime for remember-me             |
| `COOKIE_SECURE`            | `false`                                                        | Set `true` in production / HTTPS             |
| `COOKIE_SAME_SITE`         | `lax`                                                          | Use `none` with HTTPS for cross-site cookies |
| `AUDIT_LOG_DIR`            | `storage/logs`                                                 | Directory for daily audit logs               |
| `AUDIT_LOG_RETENTION_DAYS` | `14`                                                           | Retention days for audit log files           |

Generate random secrets:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Production validation rejects placeholder secrets, local database hosts/default
credentials, disabled database TLS, insecure cookies, and localhost CORS origins.
Role and permission `code` values are immutable after creation because route
guards depend on them.

Successful login and password changes rotate the readable `csrf_token` cookie.
The frontend must read the new cookie value and use it for subsequent mutations.

The current deployment model is single-instance: rate limiting, permission
cache, and the automatic session cleanup loop are in-process. A multi-replica
deployment needs a shared throttler/cache and an external scheduler.

## Development

### App & testing scripts

| Command                 | Description                                       |
| ----------------------- | ------------------------------------------------- |
| `pnpm start:dev`        | Start in watch mode                               |
| `pnpm start`            | Start without watch                               |
| `pnpm start:prod`       | Run production build (`dist/main`)                |
| `pnpm build`            | Build application to `dist/`                      |
| `pnpm typecheck`        | Run TypeScript type check                         |
| `pnpm lint`             | Run Oxlint                                        |
| `pnpm format`           | Format `src/` and `test/` with Prettier           |
| `pnpm test`             | Run unit tests (Vitest)                           |
| `pnpm test:watch`       | Run unit tests in watch mode                      |
| `pnpm test:cov`         | Run tests with coverage                           |
| `pnpm test:e2e`         | Run Supertest E2E tests                           |
| `pnpm test:integration` | Run PostgreSQL integration tests (Testcontainers) |

To run integration tests without Docker, point `TEST_DATABASE_URL` to an empty PostgreSQL database:

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/nestjs_starter_integration pnpm test:integration
```

### Database & contract scripts

| Command                      | Description                                                   |
| ---------------------------- | ------------------------------------------------------------- |
| `pnpm db:generate`           | Generate Drizzle migration from schema changes                |
| `pnpm db:migrate`            | Run pending migrations                                        |
| `pnpm db:migrate:fresh`      | Destructive: drop `public` + `drizzle` schemas and re-migrate |
| `pnpm db:migrate:fresh:seed` | Destructive: fresh migrate followed by seed                   |
| `pnpm db:migrate:prod`       | Run migrations from compiled `dist/scripts/migrate.js`        |
| `pnpm db:seed`               | Seed permissions, roles, users, menus, and products           |
| `pnpm openapi:export`        | Build and export `contract/openapi.json`                      |
| `pnpm openapi:lint`          | Validate OpenAPI 3.1 artifact                                 |
| `pnpm contract:test`         | Run static contract tests against `openapi.json`              |
| `pnpm contract:schemathesis` | Run Schemathesis against live API (requires Docker)           |

### Docker

```bash
docker compose up --build
```

Compose starts PostgreSQL 16, runs the `migrate` service (`dist/scripts/migrate.js`), and serves the API on port `3000`. Ensure `JWT_ACCESS_SECRET` and `CSRF_SECRET` are set in `.env`.

The demo seeder is opt-in and never runs automatically:

```bash
docker compose --profile seed run --rm seed
```

Set `SEED_PASSWORD` when seeding. The seed refuses to run against
`NODE_ENV=production` unless `ALLOW_SEED=true` is set explicitly. Audit logs are
mounted at `./storage/logs` so they survive container recreation.

Before submitting changes, run:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Project structure

```text
src/
├── common/          # Filters, guards, interceptors, pipes, query helpers
├── config/          # Environment validation
├── database/        # Drizzle schema, migrations, seeds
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
├── scripts/         # Migration, seed, and OpenAPI export scripts
├── app.module.ts
└── main.ts
```

## API contract

The backend owns `contract/openapi.json` and pairs with [shadcn-vue-starter](https://github.com/alimurrofid/shadcn-vue-starter).

When endpoints or DTOs change:

```bash
pnpm openapi:export
pnpm contract:test
```

Then copy `contract/openapi.json` to the frontend repository and run `pnpm api:generate` there. Do not edit `contract/openapi.json` manually.

## Audit log

Important mutations are written as JSON Lines to `storage/logs/audit-YYYY-MM-DD.log` with daily rotation and configurable retention (`AUDIT_LOG_RETENTION_DAYS`). Passwords, tokens, cookies, and hashes are never logged.

## Troubleshooting

- **`ECONNREFUSED 127.0.0.1:5432`** — PostgreSQL is not running; start the PostgreSQL service and check `DATABASE_URL`.
- **`password authentication failed for user "postgres"`** — Verify the database password in `.env`.
- **CORS errors in frontend** — Add the frontend origin (e.g. `http://localhost:5173`) to `CORS_ORIGINS` and restart the server.
- **Cookies not sent** — Ensure the frontend uses `credentials: 'include'`. For cross-site setups, set `COOKIE_SAME_SITE=none` and `COOKIE_SECURE=true` over HTTPS.

## License

[MIT](./LICENSE) © 2026 [alimurrofid](https://github.com/alimurrofid)
