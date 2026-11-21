import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';
import { OptionalField } from '../../common/decorators/optional-field.decorator.js';

const CODE_PATTERN = /^[a-z0-9._-]+$/;

export class CreateRoleDto {
  @IsString()
  @IsNotEmpty()
  @Length(3, 50)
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
  @Length(1, 2000)
  description?: string | null;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}

export class UpdateRoleDto {
  @OptionalField()
  @IsString()
  @Length(3, 50)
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
  @Length(1, 2000)
  description?: string | null;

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
