import { randomUUID } from 'node:crypto';

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i];
    }
  }
  return out;
}

/**
 * Normalizes an incoming `X-Request-ID` header into a safe HTTP header token
 * so untrusted control characters never trigger `ERR_INVALID_CHAR` in Express.
 */
export function sanitizeRequestId(raw: unknown): string {
  if (typeof raw !== 'string') {
    return randomUUID();
  }
  const cleaned = stripControlChars(raw).trim().slice(0, 100);
  return cleaned || randomUUID();
}
