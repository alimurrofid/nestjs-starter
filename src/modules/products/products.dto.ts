import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { OptionalField } from '../../common/decorators/optional-field.decorator.js';
import { Trim } from '../../common/utils/dto.js';

// PostgreSQL numeric(15,2): 13 integer digits and 2 decimal places.
const MAX_PRICE = 9_999_999_999_999.99;
const INT4_MAX = 2_147_483_647;

export class CreateProductDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @Length(1, 50)
  code!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @Length(1, 150)
  name!: string;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  brand?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  category?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 30)
  unit?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 5000)
  description?: string | null;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_PRICE)
  price!: number;

  @IsInt()
  @Min(0)
  @Max(INT4_MAX)
  stock!: number;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}

export class UpdateProductDto {
  @Trim()
  @OptionalField()
  @IsString()
  @Length(1, 50)
  code?: string;

  @Trim()
  @OptionalField()
  @IsString()
  @Length(1, 150)
  name?: string;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  brand?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  category?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 30)
  unit?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 5000)
  description?: string | null;

  @OptionalField()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_PRICE)
  price?: number;

  @OptionalField()
  @IsInt()
  @Min(0)
  @Max(INT4_MAX)
  stock?: number;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}
