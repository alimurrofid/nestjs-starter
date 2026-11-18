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

const USERNAME_PATTERN = /^[a-z0-9._-]+$/;

export class CreateUserDto {
  @IsString()
  @IsNotEmpty()
  @Length(1, 100)
  name!: string;

  @IsString()
  @IsNotEmpty()
  @Length(3, 50)
  @Matches(USERNAME_PATTERN, {
    message: 'Username hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  })
  username!: string;

  @IsOptional()
  @IsEmail()
  @Length(3, 150)
  email?: string;

  @IsOptional()
  @IsString()
  @Length(1, 30)
  phone?: string;

  @IsOptional()
  @IsString()
  @Length(1, 2000)
  address?: string;

  @IsString()
  @Length(12, 255)
  password!: string;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsInt({ each: true })
  roles?: number[];
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(3, 50)
  @Matches(USERNAME_PATTERN, {
    message: 'Username hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  })
  username?: string;

  @IsOptional()
  @IsEmail()
  @Length(3, 150)
  email?: string;

  @IsOptional()
  @IsString()
  @Length(1, 30)
  phone?: string;

  @IsOptional()
  @IsString()
  @Length(1, 2000)
  address?: string;

  @IsOptional()
  @IsString()
  @Length(12, 255)
  password?: string;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;

  @IsOptional()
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

