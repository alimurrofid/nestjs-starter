/** Normalizes optional nullable text fields: trims and turns blank strings into null. */
export function trimNullable(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** Returns true when at least one field on a PATCH DTO was provided. */
export function hasDefinedFields(dto: object): boolean {
  return Object.values(dto).some((value) => value !== undefined);
}
