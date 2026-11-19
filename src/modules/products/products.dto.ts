import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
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

// PostgreSQL numeric(15,2): 13 integer digits and 2 decimal places.
const MAX_PRICE = 9_999_999_999_999.99;

export class CreateProductDto {
  @IsString()
  @IsNotEmpty()
  @Length(1, 50)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @Length(1, 150)
  name!: string;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  brand?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  category?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 30)
  unit?: string | null;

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
  stock!: number;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}

export class UpdateProductDto {
  @OptionalField()
  @IsString()
  @Length(1, 50)
  code?: string;

  @OptionalField()
  @IsString()
  @Length(1, 150)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  brand?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  category?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 30)
  unit?: string | null;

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
  stock?: number;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}

export class BulkDeleteDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsInt({ each: true })
  ids!: number[];
}
