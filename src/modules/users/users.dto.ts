import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
} from 'class-validator';
import { OptionalField } from '../../common/decorators/optional-field.decorator.js';

export class CreateUserDto {
  @IsString()
  @IsNotEmpty()
  @Length(1, 100)
  name!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @Length(3, 50)
  @Matches(/^[a-zA-Z0-9._]+$/, {
    message: 'Username hanya boleh huruf, angka, underscore, dan titik.',
  })
  username!: string;

  @IsOptional()
  @IsEmail()
  @Length(3, 150)
  email?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 30)
  phone?: string | null;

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
  roles?: number[];
}

export class UpdateUserDto {
  @OptionalField()
  @IsString()
  @Length(1, 100)
  name?: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @OptionalField()
  @IsString()
  @Length(3, 50)
  @Matches(/^[a-zA-Z0-9._]+$/, {
    message: 'Username hanya boleh huruf, angka, underscore, dan titik.',
  })
  username?: string;

  @IsOptional()
  @IsEmail()
  @Length(3, 150)
  email?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 30)
  phone?: string | null;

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
  roles?: number[];
}

export class BulkDeleteDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsInt({ each: true })
  ids!: number[];
}
