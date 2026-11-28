import { Transform, Type } from 'class-transformer';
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
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { OptionalField } from '../../common/decorators/optional-field.decorator.js';
import { Trim } from '../../common/utils/dto.js';

const CODE_PATTERN = /^[a-z0-9._-]+$/;
const INT4_MAX = 2_147_483_647;

export class MenuTreeQueryDto {
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (value === true || value === 'true' || value === '1') return true;
    if (value === false || value === 'false' || value === '0') return false;
    return value;
  })
  @IsBoolean()
  include_inactive?: boolean;
}

export class CreateMenuDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @Length(2, 50)
  @Matches(CODE_PATTERN, {
    message: 'Code hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  })
  code!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @Length(1, 100)
  name!: string;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 255)
  @Matches(/^\//, { message: 'URL harus diawali dengan /.' })
  url?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 50)
  icon?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  parent_id?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  permission_id?: number | null;

  @OptionalField()
  @IsInt()
  @Min(0)
  @Max(INT4_MAX)
  sort_order?: number;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}

export class UpdateMenuDto {
  @Trim()
  @OptionalField()
  @IsString()
  @Length(2, 50)
  @Matches(CODE_PATTERN, {
    message: 'Code hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  })
  code?: string;

  @Trim()
  @OptionalField()
  @IsString()
  @Length(1, 100)
  name?: string;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 255)
  @Matches(/^\//, { message: 'URL harus diawali dengan /.' })
  url?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 50)
  icon?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  parent_id?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  permission_id?: number | null;

  @OptionalField()
  @IsInt()
  @Min(0)
  @Max(INT4_MAX)
  sort_order?: number;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}

export class ReorderItemDto {
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  id!: number;

  @IsInt()
  @Min(0)
  @Max(INT4_MAX)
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
