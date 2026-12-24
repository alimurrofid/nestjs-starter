import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pgInt4, trimmedString } from '../../common/zod/zod.helpers.js';

// PostgreSQL numeric(15,2): 13 integer digits and 2 decimal places.
const MAX_PRICE = 9_999_999_999_999.99;

const priceSchema = z
  .number()
  .min(0)
  .max(MAX_PRICE)
  .refine(
    (value) => Number.isFinite(value) && Number(value.toFixed(2)) === value,
    {
      message: 'Price may have at most 2 decimal places.',
    },
  );

export const CreateProductSchema = z.strictObject({
  code: trimmedString(1, 50),
  name: trimmedString(1, 150),
  brand: trimmedString(1, 100),
  category: trimmedString(1, 100),
  unit: trimmedString(1, 30),
  description: trimmedString(1, 5000).nullish(),
  price: priceSchema,
  stock: pgInt4(0),
  is_active: z.boolean().optional(),
});

export class CreateProductDto extends createZodDto(CreateProductSchema) {}

export const UpdateProductSchema = CreateProductSchema.partial();

export class UpdateProductDto extends createZodDto(UpdateProductSchema) {}
