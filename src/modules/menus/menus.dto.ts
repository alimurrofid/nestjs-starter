import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { OptionalField } from '../../common/decorators/optional-field.decorator.js';

const CODE_PATTERN = /^[a-z0-9._-]+$/;

export class CreateMenuDto {
  @IsString()
  @IsNotEmpty()
  @Length(2, 50)
  @Matches(CODE_PATTERN, {
    message: 'Code hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  })
  code!: string;

  @IsString()
  @IsNotEmpty()
  @Length(1, 100)
  name!: string;

  @IsOptional()
  @IsString()
  @Length(1, 255)
  @Matches(/^\//, { message: 'URL harus diawali dengan /.' })
  url?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 50)
  icon?: string | null;

  @IsOptional()
  @IsInt()
  parent_id?: number | null;

  @IsOptional()
  @IsInt()
  permission_id?: number | null;

  @OptionalField()
  @IsInt()
  @Min(0)
  sort_order?: number;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}

export class UpdateMenuDto {
  @OptionalField()
  @IsString()
  @Length(2, 50)
  @Matches(CODE_PATTERN, {
    message: 'Code hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  })
  code?: string;

  @OptionalField()
  @IsString()
  @Length(1, 100)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 255)
  @Matches(/^\//, { message: 'URL harus diawali dengan /.' })
  url?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 50)
  icon?: string | null;

  @IsOptional()
  @IsInt()
  parent_id?: number | null;

  @IsOptional()
  @IsInt()
  permission_id?: number | null;

  @OptionalField()
  @IsInt()
  @Min(0)
  sort_order?: number;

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

export class ReorderItemDto {
  @IsInt()
  id!: number;

  @IsInt()
  @Min(0)
  sort_order!: number;
}

export class ReorderMenusDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsObject({ each: true })
  @ArrayUnique((item: ReorderItemDto) => item.id)
  @ValidateNested({ each: true })
  @Type(() => ReorderItemDto)
  items!: ReorderItemDto[];
}
