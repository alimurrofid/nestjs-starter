import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';
import { OptionalField } from '../../common/decorators/optional-field.decorator.js';
import { Trim } from '../../common/utils/dto.js';

const CODE_PATTERN = /^[a-z0-9._-]+$/;

export class CreatePermissionDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @Length(3, 100)
  @Matches(CODE_PATTERN, {
    message: 'Code hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  })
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
  group_name?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 2000)
  description?: string | null;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}

export class UpdatePermissionDto {
  @Trim()
  @OptionalField()
  @IsString()
  @Length(3, 100)
  @Matches(CODE_PATTERN, {
    message: 'Code hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  })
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
  group_name?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 2000)
  description?: string | null;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}
