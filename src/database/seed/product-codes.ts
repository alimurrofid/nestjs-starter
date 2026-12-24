/**
 * Normalizes product codes to the database's case-insensitive uniqueness rule.
 */
export function normalizeProductCode(code: string): string {
  return code.trim().toLowerCase();
}

/**
 * Builds the set used to decide which seed SKUs already exist, regardless of
 * the casing stored by API consumers.
 */
export function buildProductCodeSet(codes: Iterable<string>): Set<string> {
  return new Set(Array.from(codes, (code) => normalizeProductCode(code)));
}
