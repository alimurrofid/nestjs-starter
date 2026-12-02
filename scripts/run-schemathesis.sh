#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${SCHEMATHESIS_BASE_URL:-http://localhost:3000/api/v1}"
DOCKER_BASE_URL="${SCHEMATHESIS_DOCKER_BASE_URL:-http://host.docker.internal:3000/api/v1}"
SEED_PASSWORD="${SEED_PASSWORD:-password}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTRACT_DIR="$ROOT_DIR/contract"
if command -v cygpath >/dev/null 2>&1; then
  CONTRACT_DIR="$(cygpath -w "$CONTRACT_DIR")"
fi
IMAGE="${SCHEMATHESIS_IMAGE:-schemathesis/schemathesis:stable}"
JAR="$(mktemp)"
CSRF_JSON="$(mktemp)"
trap 'rm -f "$JAR" "$CSRF_JSON"' EXIT

curl -fsS -c "$JAR" "$BASE_URL/auth/csrf" -o "$CSRF_JSON"
CSRF="$(node -e "
  const fs = require('node:fs');
  const body = JSON.parse(fs.readFileSync(process.argv[1], 'utf8'));
  process.stdout.write(body.data.token);
" "$CSRF_JSON")"

curl -fsS -b "$JAR" -c "$JAR" \
  -H 'Content-Type: application/json' \
  -H 'X-Requested-With: XMLHttpRequest' \
  -H "X-CSRF-Token: $CSRF" \
  -d "{\"username\":\"superadmin\",\"password\":\"$SEED_PASSWORD\"}" \
  "$BASE_URL/auth/login" >/dev/null

COOKIE="$(node -e "
  const fs = require('node:fs');
  const lines = fs.readFileSync(process.argv[1], 'utf8').split(/\r?\n/);
  const cookies = [];
  for (const line of lines) {
    if (!line || line.startsWith('# ') || line.startsWith('#\\t')) continue;
    const value = line.startsWith('#HttpOnly_') ? line.slice('#HttpOnly_'.length) : line;
    const parts = value.split('\\t');
    if (parts.length >= 7) cookies.push(parts[5] + '=' + parts[6]);
  }
  process.stdout.write(cookies.join('; '));
" "$JAR")"

# Login rotates the CSRF token, so read the new value from the cookie jar.
CSRF="$(node -e "
  const fs = require('node:fs');
  const lines = fs.readFileSync(process.argv[1], 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const value = line.startsWith('#HttpOnly_') ? line.slice('#HttpOnly_'.length) : line;
    const parts = value.split('\\t');
    if (parts.length >= 7 && parts[5] === 'csrf_token') {
      process.stdout.write(parts[6]);
      break;
    }
  }
" "$JAR")"

common=(
  --url "$DOCKER_BASE_URL"
  --header "Cookie: $COOKIE"
  --header "X-CSRF-Token: $CSRF"
  --header "X-Requested-With: XMLHttpRequest"
  --checks all
  --exclude-checks negative_data_rejection,unsupported_method
  --max-examples 10
)

docker_cmd=(docker)
if command -v cygpath >/dev/null 2>&1; then
  docker_cmd=(env MSYS_NO_PATHCONV=1 docker)
fi

"${docker_cmd[@]}" run --rm \
  --add-host=host.docker.internal:host-gateway \
  -v "$CONTRACT_DIR:/contract:ro" \
  "$IMAGE" run /contract/openapi.json \
  "${common[@]}" \
  --include-path-regex '^/(auth/(me|csrf|login)|health|dashboard/summary|products|users|roles|permissions|role-permissions|user-access|menus/tree)$'
