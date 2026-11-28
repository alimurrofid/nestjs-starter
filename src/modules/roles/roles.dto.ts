import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { trimmedPattern, trimmedString } from '../../common/zod/zod.helpers.js';

const CODE_PATTERN = /^[a-z0-9._-]+$/;

export const CreateRoleSchema = z.strictObject({
  code: trimmedPattern(
    3,
    50,
    CODE_PATTERN,
    'Code hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  ),
  name: trimmedString(1, 100),
  description: trimmedString(1, 2000).nullish(),
  is_active: z.boolean().optional(),
});

export class CreateRoleDto extends createZodDto(CreateRoleSchema) {}

export const UpdateRoleSchema = CreateRoleSchema.partial();

export class UpdateRoleDto extends createZodDto(UpdateRoleSchema) {}
