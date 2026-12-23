import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { trimmedPattern, trimmedString } from '../../common/zod/zod.helpers.js';

const CODE_PATTERN = /^[a-z0-9._-]+$/;

export const CreatePermissionSchema = z.strictObject({
  code: trimmedPattern(
    3,
    100,
    CODE_PATTERN,
    'Code may only contain lowercase letters, numbers, underscores, dots, and hyphens.',
  ),
  name: trimmedString(1, 150),
  group_name: trimmedString(1, 100),
  description: trimmedString(1, 2000).nullish(),
  is_active: z.boolean().optional(),
});

export class CreatePermissionDto extends createZodDto(CreatePermissionSchema) {}

// Permission codes are referenced by route guards; renaming one would silently
// revoke access for every non-super-admin. Treat the code as immutable.
export const UpdatePermissionSchema = CreatePermissionSchema.partial().omit({
  code: true,
});

export class UpdatePermissionDto extends createZodDto(UpdatePermissionSchema) {}
