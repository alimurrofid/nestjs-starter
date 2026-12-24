import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  allUnique,
  pgInt4,
  pgIntId,
  queryBoolean,
  trimmedPattern,
  trimmedString,
} from '../../common/zod/zod.helpers.js';

const CODE_PATTERN = /^[a-z0-9._-]+$/;
// Relative app path starting with a single "/" (rejects protocol-relative "//" and "/\").
const MENU_URL_PATTERN = /^\/(?:[^/\\].*)?$/;

export const MenuTreeQuerySchema = z.object({
  include_inactive: queryBoolean().meta({
    description: 'Include inactive menus.',
  }),
});

export class MenuTreeQueryDto extends createZodDto(MenuTreeQuerySchema) {}

export const CreateMenuSchema = z.strictObject({
  code: trimmedPattern(
    2,
    50,
    CODE_PATTERN,
    'Code may only contain lowercase letters, numbers, underscores, dots, and hyphens.',
  ),
  name: trimmedString(1, 100),
  url: trimmedPattern(
    1,
    255,
    MENU_URL_PATTERN,
    'URL must be a relative path starting with a single /.',
  ).nullish(),
  icon: trimmedString(1, 50).nullish(),
  parent_id: pgIntId().nullish(),
  permission_id: pgIntId(),
  sort_order: pgInt4(0),
  is_active: z.boolean().optional(),
});

export class CreateMenuDto extends createZodDto(CreateMenuSchema) {}

export const UpdateMenuSchema = CreateMenuSchema.partial();

export class UpdateMenuDto extends createZodDto(UpdateMenuSchema) {}

export const ReorderItemSchema = z
  .strictObject({
    id: pgIntId(),
    sort_order: pgInt4(0),
  })
  .meta({ id: 'ReorderItemDto' });

export class ReorderItemDto extends createZodDto(ReorderItemSchema) {}

export const ReorderMenusSchema = z.strictObject({
  items: z
    .array(ReorderItemSchema)
    .min(1)
    .max(500)
    .refine((items) => allUnique(items.map((item) => item.id)), {
      message: 'Menu IDs in reorder must not contain duplicates.',
    })
    .meta({ uniqueItems: true }),
});

export class ReorderMenusDto extends createZodDto(ReorderMenusSchema) {}
