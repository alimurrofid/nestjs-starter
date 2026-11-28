import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { OptionalField } from '../../common/decorators/optional-field.decorator.js';
import { Trim } from '../../common/utils/dto.js';

export class CreateUserDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @Length(1, 100)
  name!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @Length(3, 50)
  @Matches(/^[a-zA-Z0-9._]+$/, {
    message: 'Username hanya boleh huruf, angka, underscore, dan titik.',
  })
  username!: string;

  @Trim()
  @IsOptional()
  @IsEmail()
  @Length(3, 150)
  email?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 30)
  phone?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 2000)
  address?: string | null;

  @IsString()
  @Length(12, 255)
  password!: string;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;

  @OptionalField()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(Number.MAX_SAFE_INTEGER, { each: true })
  roles?: number[];
}

export class UpdateUserDto {
  @Trim()
  @OptionalField()
  @IsString()
  @Length(1, 100)
  name?: string;

  @Trim()
  @OptionalField()
  @IsString()
  @Length(3, 50)
  @Matches(/^[a-zA-Z0-9._]+$/, {
    message: 'Username hanya boleh huruf, angka, underscore, dan titik.',
  })
  username?: string;

  @Trim()
  @IsOptional()
  @IsEmail()
  @Length(3, 150)
  email?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 30)
  phone?: string | null;

  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 2000)
  address?: string | null;

  @OptionalField()
  @IsString()
  @Length(12, 255)
  password?: string;

  @OptionalField()
  @IsBoolean()
  is_active?: boolean;

  @OptionalField()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(Number.MAX_SAFE_INTEGER, { each: true })
  roles?: number[];
}
