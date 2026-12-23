import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  trimmedEmail,
  trimmedPattern,
  trimmedString,
} from '../../common/zod/zod.helpers.js';

const USERNAME_PATTERN = /^[a-zA-Z0-9._]+$/;

export const LoginSchema = z.strictObject({
  username: trimmedString(3, 50),
  password: z.string().min(1).max(255),
  remember: z.boolean().default(false),
});

export class LoginDto extends createZodDto(LoginSchema) {}

export const UpdateProfileSchema = z.strictObject({
  name: trimmedString(1, 100).optional(),
  username: trimmedPattern(
    3,
    50,
    USERNAME_PATTERN,
    'Username may only contain letters, numbers, underscores, and dots.',
  ).optional(),
  email: trimmedEmail(3, 150).nullish(),
  phone: trimmedString(1, 30).nullish(),
  address: trimmedString(1, 2000).nullish(),
});

export class UpdateProfileDto extends createZodDto(UpdateProfileSchema) {}

export const ChangePasswordSchema = z.strictObject({
  current_password: z.string().min(1).max(255),
  password: z.string().min(12).max(255),
  password_confirmation: z.string().min(1).max(255),
});

export class ChangePasswordDto extends createZodDto(ChangePasswordSchema) {}
