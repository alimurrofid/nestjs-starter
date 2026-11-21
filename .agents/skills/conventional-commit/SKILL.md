---
name: conventional-commit
description: Standard procedure for auditing git diffs, grouping commits atomically, writing Conventional Commits format, and asking for user confirmation before committing.
---

# Conventional Commit Skill

Use this skill whenever you are about to commit, organize git history, or when the user asks to "commit changes" or "create a commit".

---

## 1. Absolute Rules Before Execution

> [!CAUTION]
> **STRICTLY FORBIDDEN** to run `git add .` blindly or execute `git commit` without explicit user approval. You **MUST** present a commit group plan and wait for the user's confirmation first.
>
> **FORBIDDEN** to add watermarks, `Co-Authored-By` trailers, `Generated with ...`, or any AI attribution to commit messages — unless the user explicitly requests it. The commit message should only contain the Conventional Commit header and a brief body.

---

## 2. Step-by-Step Workflow

```mermaid
flowchart TD
    S1["1. Audit Status: git status --short & git diff"] --> S2["2. Group Files by Single Responsibility"]
    S2 --> S3["3. Determine Type & Scope per Specification"]
    S3 --> S4["4. Write Commit Plan Proposal & Present to User"]
    S4 --> S5{"5. Does User Approve?"}
    S5 -->|Not yet / Needs revision| S4
    S5 -->|Yes / Approved| S6["6. Execute Staging & Commit per Group"]
```

### Step 1: Audit History & Status
Run audit commands:
```bash
git status --short
git diff --stat
```
Understand every modified, newly created, or deleted file.

### Step 2: Group Changes Atomically
Split changes into independent commits. Do not combine:
- Database/backend changes with frontend styling changes.
- New feature additions with bug fixes or tooling configuration updates.

### Step 3: Conventional Commits 1.0.0 Format
Use the pattern:
```text
<type>(<scope>): <short imperative subject in lowercase>

[optional body explaining the reason for the change]
[optional footer: BREAKING CHANGE or issue references]
```

**Allowed Types**:
- `feat`: New feature or module (e.g. `feat(ui): add progress and combobox components`).
- `fix`: Bug fix (e.g. `fix(auth): resolve redirect loop on expired session`).
- `refactor`: Code restructuring without changing functionality (e.g. `refactor(controllers): simplify query builder`).
- `chore`: Maintenance tasks, tooling config, or dependencies (e.g. `chore(deps): update pnpm packages`).
- `docs`: Documentation updates or additions (e.g. `docs: update agentic workflow recipes`).
- `test`: Unit/feature test additions or fixes (e.g. `test(auth): add pest test for invalid login`).
- `style`: Whitespace, formatting, or semicolon adjustments without logic changes.
- `perf`: Code or query performance improvements.

### Step 4: Present the Commit Plan to the User
Show a clear table or list:
```markdown
### Commit Plan:
1. **Group 1**: `feat(scope): description`
   - Files: `path/to/file1`, `path/to/file2`
   - Summary: Reason and impact of the changes.
2. **Group 2**: `fix(scope): description`
   - Files: `path/to/file3`
   - Summary: Reason and impact of the changes.
```
Ask: *"Do you approve the commit plan above for execution?"*

### Step 5: Execute After Approval
After the user confirms:
```bash
git add <specific-files-for-group-1>
git commit -m "type(scope): commit message"
```
Repeat until all changes are committed separately and cleanly.

---

## 3. Backend-Specific Scopes (nestjs-starter)

Common scopes for this repository:

- `auth` — login, logout, refresh, CSRF, sessions, cookies
- `rbac` — roles, permissions, guards, effective permissions
- `menus` — menu tree, ordering, subtree operations
- `products`, `users`, `roles`, `permissions`, `access` — resource modules
- `db` — schema, migrations, seeders
- `api` — controllers, DTOs, mappers, OpenAPI
- `common` — filters, interceptors, query helpers, guards
- `config` — env validation, app bootstrap
- `test` / `e2e` — test files
- `ci` / `docker` — workflow, Dockerfile, compose
- `deps` — dependency updates

Example: `feat(products): add bulk delete endpoint`, `fix(menus): prevent parent cycle on update`, `test(e2e): cover refresh token rotation`.

## 4. Notes for This Repository

- Use **pnpm** only; never commit `package-lock.json` or `yarn.lock`.
- Never stage `.env`, secrets, generated credentials, `dist`, coverage, or `storage/logs`.
- `contract/openapi.json` changes belong in their own commit (`chore(api)` or `feat(api)`).
- Migrations are forward-only; schema + migration + seed changes go together in one commit.
- Audit logs are file-based in `storage/logs`; never commit them.
- Run `pnpm lint && pnpm typecheck && pnpm test` before proposing commits for non-trivial changes.
- The system-level git trailer (`Generated with Devin` / `Co-Authored-By`) is only added when the user explicitly asks for it — default to clean Conventional Commits per this skill.
