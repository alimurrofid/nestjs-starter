import { z } from 'zod';

export const INT4_MAX = 2_147_483_647;
export const MAX_PG_BIGINT_SAFE = Number.MAX_SAFE_INTEGER;

export function trimInput(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export function emptyStringToUndefined(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function trimmedString(min: number, max: number) {
  return z.string().trim().min(min).max(max);
}

export function trimmedPattern(
  min: number,
  max: number,
  pattern: RegExp,
  message: string,
) {
  return z.string().trim().min(min).max(max).regex(pattern, { message });
}

export function trimmedEmail(min = 3, max = 150) {
  return z.preprocess(trimInput, z.email().min(min).max(max));
}

export function pgIntId() {
  return z.number().int().min(1).max(MAX_PG_BIGINT_SAFE);
}

export function pgInt4(min = 0) {
  return z.number().int().min(min).max(INT4_MAX);
}

export function isoDatetime() {
  return z.iso.datetime();
}

export function allUnique(values: readonly unknown[]): boolean {
  return new Set(values).size === values.length;
}

export function queryInt<TSchema extends z.ZodType>(schema: TSchema) {
  return z.preprocess((value) => {
    const normalized = emptyStringToUndefined(value);
    if (normalized === undefined) return undefined;
    if (typeof normalized === 'string') {
      const parsed = Number(normalized);
      return Number.isFinite(parsed) ? parsed : normalized;
    }
    return normalized;
  }, schema);
}

export function queryString<TSchema extends z.ZodType>(schema: TSchema) {
  return z.preprocess(emptyStringToUndefined, schema);
}

export function queryBoolean(defaultValue?: boolean) {
  const base =
    defaultValue === undefined
      ? z.boolean().optional()
      : z.boolean().default(defaultValue);

  return z.preprocess((value) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (value === true || value === 'true' || value === '1') return true;
    if (value === false || value === 'false' || value === '0') return false;
    return value;
  }, base);
}
