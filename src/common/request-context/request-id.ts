import { randomUUID } from 'node:crypto';

const REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * Validates an incoming `X-Request-ID` header against a strict token allowlist
 * so untrusted characters never trigger header injection or `ERR_INVALID_CHAR`.
 */
export function sanitizeRequestId(raw: unknown): string {
  if (typeof raw !== 'string') {
    return randomUUID();
  }
  const trimmed = raw.trim();
  return REQUEST_ID_RE.test(trimmed) ? trimmed : randomUUID();
}
