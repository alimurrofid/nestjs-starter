import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { allUnique, pgIntId } from '../../common/zod/zod.helpers.js';

export const SetRolePermissionsSchema = z.strictObject({
  permissions: z
    .array(pgIntId())
    .max(500)
    .refine(allUnique, { message: 'Permissions must not contain duplicates.' })
    .meta({ uniqueItems: true }),
});

export class SetRolePermissionsDto extends createZodDto(
  SetRolePermissionsSchema,
) {}

export const SetUserAccessSchema = z.strictObject({
  roles: z
    .array(pgIntId())
    .max(50)
    .refine(allUnique, { message: 'Roles must not contain duplicates.' })
    .meta({ uniqueItems: true }),
  direct_permissions: z
    .array(pgIntId())
    .max(100)
    .refine(allUnique, { message: 'Permissions must not contain duplicates.' })
    .meta({ uniqueItems: true }),
});

export class SetUserAccessDto extends createZodDto(SetUserAccessSchema) {}
