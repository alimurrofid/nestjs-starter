import { describe, expect, it } from 'vitest';
import { sanitizeRequestId } from './request-id.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('sanitizeRequestId', () => {
  it('accepts safe allowlisted request IDs', () => {
    expect(sanitizeRequestId('req_123.abc-456')).toBe('req_123.abc-456');
    expect(sanitizeRequestId('  audit-run-1  ')).toBe('audit-run-1');
  });

  it('replaces invalid, CRLF, whitespace-containing, or overly long IDs with a UUID', () => {
    for (const bad of [
      undefined,
      123,
      '',
      'req\r\nX-Injected: 1',
      'req with spaces',
      'req/slash',
      'a'.repeat(101),
    ]) {
      expect(sanitizeRequestId(bad)).toMatch(UUID_RE);
    }
  });
});
