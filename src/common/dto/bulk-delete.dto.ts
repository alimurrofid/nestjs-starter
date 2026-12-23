import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { allUnique, pgIntId } from '../zod/zod.helpers.js';

export const BulkDeleteSchema = z.strictObject({
  ids: z
    .array(pgIntId())
    .min(1)
    .max(100)
    .refine(allUnique, { message: 'IDs must not contain duplicates.' })
    .meta({ uniqueItems: true }),
});

export class BulkDeleteDto extends createZodDto(BulkDeleteSchema) {}

export const BulkDeleteResultSchema = z
  .object({
    deleted: z.number().int().min(0).meta({ example: 3 }),
  })
  .meta({ id: 'BulkDeleteResult' });

export type BulkDeleteResult = z.infer<typeof BulkDeleteResultSchema>;
