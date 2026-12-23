import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { trimmedPattern, trimmedString } from '../../common/zod/zod.helpers.js';

const CODE_PATTERN = /^[a-z0-9._-]+$/;

export const CreateRoleSchema = z.strictObject({
  code: trimmedPattern(
    3,
    50,
    CODE_PATTERN,
    'Code may only contain lowercase letters, numbers, underscores, dots, and hyphens.',
  ),
  name: trimmedString(1, 100),
  description: trimmedString(1, 2000).nullish(),
  is_active: z.boolean().optional(),
});

export class CreateRoleDto extends createZodDto(CreateRoleSchema) {}

// Role codes are stable business keys; changing them can break seed data and
// any external integration that references the role.
export const UpdateRoleSchema = CreateRoleSchema.partial().omit({ code: true });

export class UpdateRoleDto extends createZodDto(UpdateRoleSchema) {}
