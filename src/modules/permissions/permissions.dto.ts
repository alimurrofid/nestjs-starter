import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { trimmedPattern, trimmedString } from '../../common/zod/zod.helpers.js';

const CODE_PATTERN = /^[a-z0-9._-]+$/;

export const CreatePermissionSchema = z.strictObject({
  code: trimmedPattern(
    3,
    100,
    CODE_PATTERN,
    'Code hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  ),
  name: trimmedString(1, 150),
  group_name: trimmedString(1, 100).nullish(),
  description: trimmedString(1, 2000).nullish(),
  is_active: z.boolean().optional(),
});

export class CreatePermissionDto extends createZodDto(CreatePermissionSchema) {}

export const UpdatePermissionSchema = CreatePermissionSchema.partial();

export class UpdatePermissionDto extends createZodDto(UpdatePermissionSchema) {}
