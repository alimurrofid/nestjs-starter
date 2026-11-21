interface ErrorWithCause {
  code?: string;
  constraint?: string;
  cause?: unknown;
}

export function pgErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  const seen = new Set<unknown>();
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const record = current as ErrorWithCause;
    if (typeof record.code === 'string' && /^[0-9A-Z]{5}$/.test(record.code)) {
      return record.code;
    }
    current = record.cause;
  }
  return undefined;
}

export function pgErrorConstraint(error: unknown): string | undefined {
  let current: unknown = error;
  const seen = new Set<unknown>();
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const record = current as ErrorWithCause;
    if (typeof record.constraint === 'string' && record.constraint.length > 0) {
      return record.constraint;
    }
    current = record.cause;
  }
  return undefined;
}

export function isUniqueViolation(error: unknown): boolean {
  return pgErrorCode(error) === '23505';
}
