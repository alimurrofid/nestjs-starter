# NestJS Starter API

Backend API untuk starter admin. Frontend berada di repo terpisah (`shadcn-vue-starter`) dan berkomunikasi hanya lewat kontrak OpenAPI.

- **Owner**: [alimurrofid](https://github.com/alimurrofid)
- **Repository**: [alimurrofid/nestjs-starter](https://github.com/alimurrofid/nestjs-starter)
- **Frontend**: [alimurrofid/shadcn-vue-starter](https://github.com/alimurrofid/shadcn-vue-starter)
- **License**: MIT

- Kontrak API: [`../API-CONTRACT.md`](../API-CONTRACT.md)
- Rencana implementasi backend: [`../PRD-BACKEND-NEST.md`](../PRD-BACKEND-NEST.md)
- Rencana frontend: [`../PRD-FRONTEND.md`](../PRD-FRONTEND.md)

> Status: backend API v1 selesai diimplementasikan — auth cookie/CSRF, RBAC, menu tree, seluruh modul CRUD (products, users, roles, permissions, menus, access, dashboard), OpenAPI export, dan e2e test. `contract/openapi.json` siap disalin ke frontend.

---

## Stack

- NestJS 12 (ESM)
- TypeScript 6 (`NodeNext`, strict)
- PostgreSQL 16/17
- Drizzle ORM + Drizzle Kit
- pnpm 11
- Vitest 4
- OpenAPI (`@nestjs/swagger`)

---

## Prasyarat

- Node.js 22+
- pnpm 11+
- PostgreSQL 16/17
- Git

Cek versi:

```bash
node --version
pnpm --version
psql --version
```

---

## Database lokal

Contoh konfigurasi lokal:

| Item | Nilai |
|---|---|
| Database | `nestjs_starter` |
| Host | `localhost` |
| Port | `5432` |
| User | `postgres` |
| Password | `postgres` |
| URL | `postgresql://postgres:postgres@localhost:5432/nestjs_starter` |

Verifikasi koneksi:

```bash
psql "postgresql://postgres:postgres@localhost:5432/nestjs_starter" -c "select current_database(), current_user;"
```

Jika database belum ada di mesin lain:

```bash
psql -U postgres -c "CREATE DATABASE nestjs_starter;"
```

Jangan membuat database baru jika `nestjs_starter` sudah ada.

> Kredensial di atas hanya untuk lokal. Jangan memakai `postgres/postgres` di production.

---

## Setup

1. Install dependency:

   ```bash
   pnpm install
   ```

2. Siapkan environment:

   ```bash
   cp .env.example .env
   ```

   File `.env` di-ignore oleh git. Jangan commit `.env` atau kredensial apa pun.

3. Pastikan `DATABASE_URL` di `.env`:

   ```env
   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/nestjs_starter
   ```

4. Siapkan database (migration + seed):

   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```

   `pnpm db:generate` dipakai saat schema Drizzle berubah untuk membuat file migration baru.

5. Jalankan aplikasi:

   ```bash
   pnpm start:dev
   ```

   API berjalan di `http://localhost:3000`, endpoint di `/api/v1`, Swagger UI di `http://localhost:3000/api/docs`.

---

## Environment

Salin dari `.env.example`. Variabel utama:

| Variabel | Default lokal | Keterangan |
|---|---|---|
| `NODE_ENV` | `development` | Mode aplikasi |
| `PORT` | `3000` | Port API |
| `FRONTEND_URL` | `http://localhost:5173` | URL frontend |
| `CORS_ORIGINS` | `http://localhost:5173` | Allowlist CORS, pisahkan dengan koma |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/nestjs_starter` | Koneksi PostgreSQL |
| `DATABASE_SSL` | `false` | `true` untuk database yang mewajibkan SSL |
| `JWT_ACCESS_SECRET` | — | Minimal 32 byte; generate random |
| `CSRF_SECRET` | — | Minimal 32 byte; generate random |
| `ACCESS_TOKEN_TTL` | `15m` | Umur access token |
| `REFRESH_TOKEN_TTL` | `7d` | Umur refresh token |
| `COOKIE_SECURE` | `false` | `true` di production/HTTPS |
| `COOKIE_SAME_SITE` | `lax` | `none` jika frontend/backend beda site (wajib HTTPS) |
| `OBSERVE_APP_KEY` | kosong | Opsional, untuk NestJS Observe |
| `OBSERVE_APP_SECRET` | kosong | Opsional |
| `AUDIT_LOG_DIR` | `storage/logs` | Direktori audit file |
| `AUDIT_LOG_RETENTION_DAYS` | `14` | Retention file audit harian |

Password seluruh user seed adalah `password` (hardcode di seeder, bukan env var). Ganti lewat menu ubah password setelah login pertama, termasuk di production.

Generate secret:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

---

## Scripts

### Tersedia sekarang

```bash
pnpm start:dev      # Development watch mode
pnpm start          # Start tanpa watch
pnpm start:prod     # Jalankan hasil build
pnpm build          # Build ke dist/
pnpm typecheck      # TypeScript check tanpa emit
pnpm lint           # Oxlint
pnpm test           # Unit test (Vitest)
pnpm test:watch     # Unit test watch
pnpm test:cov       # Coverage (service/guard/query)
pnpm test:e2e       # E2E test
pnpm test:integration # Integration test PostgreSQL (Testcontainers)
pnpm format         # Prettier
```

Integration test memakai Testcontainers dan membutuhkan Docker. Untuk menjalankan
tanpa Docker, arahkan `TEST_DATABASE_URL` ke database kosong:

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/nestjs_starter_integration \
  pnpm test:integration
```

### Database dan kontrak

```bash
pnpm db:generate    # Generate migration dari schema Drizzle
pnpm db:migrate            # Jalankan migration (drizzle-kit)
pnpm db:migrate:fresh      # DESTRUKTIF: drop schema public+drizzle, lalu migrasi ulang
pnpm db:migrate:fresh:seed # DESTRUKTIF: migrate fresh lalu jalankan seeder
pnpm db:migrate:prod       # Jalankan migration dari hasil build (untuk Docker)
pnpm db:seed               # Seed permission, role, user, menu, product (idempotent)
pnpm openapi:export # Build lalu tulis contract/openapi.json
pnpm openapi:lint   # Validasi artifact OpenAPI 3.1
pnpm contract:test  # Static contract test terhadap openapi.json
pnpm contract:schemathesis # Schemathesis terhadap API hidup (butuh Docker + API berjalan)
```

`db:migrate:fresh` dan `db:migrate:fresh:seed` menghapus seluruh data. Script menolak berjalan
saat `NODE_ENV=production` kecuali `ALLOW_DB_RESET=true` di-set secara eksplisit.

Schemathesis menjalankan login seed sebagai `superadmin`, mengirim cookie auth
dan header CSRF, lalu memvalidasi endpoint baca dan schema login. Alur mutasi
terautentikasi tetap dicakup Supertest E2E.

### Docker

```bash
docker compose up --build
```

Compose menjalankan PostgreSQL 16, service `migrate` (migration via `dist/scripts/migrate.js`, hanya butuh dependency production), lalu `api` di port `3000`. Set `JWT_ACCESS_SECRET` dan `CSRF_SECRET` di `.env` sebelum menjalankan.

Image produksi multi-stage: `node dist/scripts/migrate.js` untuk migrasi, `node dist/main.js` untuk API.

---

## Struktur target

```text
src/
├── common/          # filter, guard, interceptor, pipe, query helper
├── config/          # validasi env
├── database/        # schema, migration, seed, view/trigger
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

---

## Aturan backend

- Semua endpoint berada di `/api/v1`.
- Response sukses/error mengikuti `API-CONTRACT.md`.
- Nama field API memakai `snake_case`.
- Auth memakai HttpOnly cookie + CSRF double-submit.
- Password memakai Argon2id.
- Permission dicek di server; frontend hanya untuk UX.
- Tidak ada soft delete. `DELETE` bersifat permanen.
- Audit `created_by`/`updated_by` diisi server, bukan dari client.
- Semua mutasi database memakai transaksi bila menyentuh lebih dari satu tabel.
- Jangan menambah library baru jika package first-party NestJS sudah cukup.
- Dashboard: `total` menghitung semua baris; `active` hanya tersedia untuk products/users dan menghitung baris aktif.
- Logout tetap idempotent `204`; access token boleh hilang/kedaluwarsa selama refresh masih valid.
- Token CSRF membawa expiry yang ditandatangani dan diverifikasi server-side.

Detail lengkap ada di [`../PRD-BACKEND-NEST.md`](../PRD-BACKEND-NEST.md).

---

## Menghubungkan frontend

Frontend berada di `../shadcn-vue-starter`.

Konfigurasi `.env` frontend:

```env
VITE_SERVER_API_URL=http://localhost:3000
VITE_SERVER_API_PREFIX=/api/v1
VITE_SERVER_API_TIMEOUT=10000
```

Pastikan `CORS_ORIGINS` di backend memuat origin frontend, misalnya `http://localhost:5173`.

---

## Kontrak OpenAPI

Backend adalah pemilik `contract/openapi.json`.

Alur:

1. Implementasi endpoint + DTO Swagger.
2. Jalankan `pnpm openapi:export` (setelah script tersedia).
3. Jalankan contract test.
4. Salin `openapi.json` ke repo frontend.
5. Frontend menjalankan `pnpm api:generate`.

Jangan mengubah `openapi.json` manual.

---

## CI

`.github/workflows/ci.yml` menjalankan di setiap push/PR: install, lint, typecheck, unit test + coverage, build, migrate + seed ke PostgreSQL service, e2e test, contract test statis, Schemathesis terhadap API hidup, integration test Testcontainers, drift check `contract/openapi.json`, dan `pnpm audit`.

---

## Testing

- Unit: Vitest.
- E2E: Supertest dengan cookie/CSRF asli ke PostgreSQL (`test/*.e2e-spec.ts`).
- Contract: `test/contract.spec.ts` memvalidasi `contract/openapi.json` (operationId stabil, tanpa duplikat).

Minimal sebelum merge:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

---

## AI agent workflow

Baca [`AGENTS.md`](./AGENTS.md) sebelum mengubah kode. Aturan utama:

- Baca kontrak dan PRD di root repo.
- Gunakan pnpm, bukan npm/yarn.
- ESM: relative import berakhiran `.js`.
- Jangan memakai `__dirname`; gunakan `import.meta.dirname`.
- Vitest: `vi.fn()`, bukan `jest.fn()`.
- Jangan mengubah kontrak tanpa update `API-CONTRACT.md` dan `openapi.json`.
- Jangan commit `.env` atau secret.
- Jalankan lint, typecheck, test, dan build setelah perubahan non-trivial.

Skill agent backend ada di [`.agents/skills/nestjs-api/SKILL.md`](./.agents/skills/nestjs-api/SKILL.md).

---

## Audit log

Audit tidak disimpan di database. Setiap perubahan penting ditulis sebagai JSON Lines ke:

```text
storage/logs/audit-YYYY-MM-DD.log
```

- Rotasi harian.
- Retention dikontrol `AUDIT_LOG_RETENTION_DAYS` (default 14 hari).
- Setiap baris memuat `Controller@function`, action, actor, entity, before/after, request id, IP, dan user agent.
- Jangan mencatat password, token, cookie, atau hash.
- Direktori `storage/logs` di-ignore oleh git.

---

## Troubleshooting

### `ECONNREFUSED 127.0.0.1:5432`

PostgreSQL belum berjalan. Jalankan service PostgreSQL, lalu cek:

```bash
psql "postgresql://postgres:postgres@localhost:5432/nestjs_starter" -c "select 1;"
```

### `password authentication failed for user "postgres"`

Periksa password di `.env`. Untuk lokal ini passwordnya `postgres`.

### CORS error di frontend

Tambahkan origin frontend ke `CORS_ORIGINS`, lalu restart backend.

### Cookie tidak terkirim

- Frontend harus memakai `credentials: 'include'`.
- Jika beda site, set `COOKIE_SAME_SITE=none` dan `COOKIE_SECURE=true` dengan HTTPS.
- Pastikan `FRONTEND_URL`/`CORS_ORIGINS` benar.

---

## License

MIT License. Copyright (c) 2026 [alimurrofid](https://github.com/alimurrofid). See [`LICENSE`](./LICENSE).
