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

export const MenuTreeQuerySchema = z.object({
  include_inactive: queryBoolean().meta({
    description: 'Sertakan menu non-aktif.',
  }),
});

export class MenuTreeQueryDto extends createZodDto(MenuTreeQuerySchema) {}

export const CreateMenuSchema = z.strictObject({
  code: trimmedPattern(
    2,
    50,
    CODE_PATTERN,
    'Code hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  ),
  name: trimmedString(1, 100),
  url: trimmedPattern(1, 255, /^\//, 'URL harus diawali dengan /.').nullish(),
  icon: trimmedString(1, 50).nullish(),
  parent_id: pgIntId().nullish(),
  permission_id: pgIntId().nullish(),
  sort_order: pgInt4(0).optional(),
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
      message: 'ID menu dalam reorder tidak boleh duplikat.',
    })
    .meta({ uniqueItems: true }),
});

export class ReorderMenusDto extends createZodDto(ReorderMenusSchema) {}
