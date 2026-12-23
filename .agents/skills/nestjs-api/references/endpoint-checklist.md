# Endpoint implementation checklist

Use this checklist for every new endpoint.

## Contract

- [ ] Path and method match `contract/openapi.json`.
- [ ] Permission code matches.
- [ ] Request fields and validation rules match.
- [ ] Response fields are `snake_case`.
- [ ] Status codes match.
- [ ] Error codes match.
- [ ] Pagination meta is correct for list endpoints.
- [ ] OpenAPI operation ID is stable.

## Database

- [ ] Table/column/index migration added.
- [ ] Unique/check/FK constraints exist.
- [ ] `updated_at` trigger applies.
- [ ] No soft-delete columns.
- [ ] Multi-table write uses a transaction.
- [ ] Delete path enforces business rules.

## Auth and permission

- [ ] `@Public()` only when truly public.
- [ ] `@RequirePermissions()` on protected endpoints.
- [ ] Inactive user/role/permission is rejected.
- [ ] Super-admin behavior is correct.
- [ ] CSRF applies to mutations.
- [ ] Rate limit applies where needed.

## Service behavior

- [ ] Audit `created_by`/`updated_by` from current user.
- [ ] Duplicate conflict returns `409`.
- [ ] Not found returns `404`.
- [ ] Validation returns `422` with `errors` object.
- [ ] Self-delete/last super-admin/role-in-use rules enforced.
- [ ] No entity leakage.

## Tests

- [ ] Unit test for business rule.
- [ ] Integration test for DB constraint/transaction.
- [ ] E2E test for success + error.
- [ ] Permission test for 403.
- [ ] Pagination/filter test for list endpoint.
- [ ] Contract test covers the endpoint.

## Final checks

- [ ] `npm run lint`
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `contract/openapi.json` regenerated
- [ ] README updated if behavior changed
