import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  allUnique,
  pgIntId,
  trimmedEmail,
  trimmedPattern,
  trimmedString,
} from '../../common/zod/zod.helpers.js';

const USERNAME_PATTERN = /^[a-zA-Z0-9._]+$/;

export const CreateUserSchema = z.strictObject({
  name: trimmedString(1, 100),
  username: trimmedPattern(
    3,
    50,
    USERNAME_PATTERN,
    'Username may only contain letters, numbers, underscores, and dots.',
  ),
  email: trimmedEmail(3, 150).nullish(),
  phone: trimmedString(1, 30).nullish(),
  address: trimmedString(1, 2000).nullish(),
  password: z.string().min(12).max(255),
  is_active: z.boolean().optional(),
  roles: z
    .array(pgIntId())
    .max(50)
    .refine(allUnique, { message: 'Roles must not contain duplicates.' })
    .meta({ uniqueItems: true })
    .optional(),
});

export class CreateUserDto extends createZodDto(CreateUserSchema) {}

export const UpdateUserSchema = CreateUserSchema.partial();

export class UpdateUserDto extends createZodDto(UpdateUserSchema) {}
