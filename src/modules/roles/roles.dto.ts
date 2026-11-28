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

export class CreateRoleDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @Length(3, 50)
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
  @Length(1, 2000)
  description?: string | null;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}

export class UpdateRoleDto {
  @Trim()
  @OptionalField()
  @IsString()
  @Length(3, 50)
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
  @Length(1, 2000)
  description?: string | null;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;
}
