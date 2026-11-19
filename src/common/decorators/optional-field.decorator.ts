import { ValidateIf } from 'class-validator';

/**
 * Skips validation only when the field is absent. Unlike `@IsOptional()`, a
 * `null` value is still validated, so a non-nullable field rejects null with
 * 422 instead of reaching the database or a service as a crash.
 */
export const OptionalField = (): PropertyDecorator =>
  ValidateIf((_object: object, value: unknown) => value !== undefined);
