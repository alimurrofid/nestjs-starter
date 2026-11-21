import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsNotEmpty, IsOptional, IsString, Length, Matches } from 'class-validator';
import { OptionalField } from '../../common/decorators/optional-field.decorator.js';

export class LoginDto {
  @IsString()
  @IsNotEmpty()
  @Length(3, 50)
  username!: string;

  @IsString()
  @IsNotEmpty()
  @Length(1, 255)
  password!: string;

  @ApiPropertyOptional({ default: false })
  @OptionalField()
  @IsBoolean()
  remember: boolean = false;
}

export class UpdateProfileDto {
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
}

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  @Length(1, 255)
  current_password!: string;

  @IsString()
  @Length(12, 255)
  password!: string;

  @IsString()
  @IsNotEmpty()
  @Length(1, 255)
  password_confirmation!: string;
}
