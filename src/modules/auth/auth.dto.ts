import { IsBoolean, IsEmail, IsNotEmpty, IsOptional, IsString, Length, Matches } from 'class-validator';

export class LoginDto {
  @IsString()
  @IsNotEmpty()
  @Length(3, 50)
  username!: string;

  @IsString()
  @IsNotEmpty()
  @Length(1, 255)
  password!: string;

  @IsOptional()
  @IsBoolean()
  remember: boolean = false;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(3, 50)
  @Matches(/^[a-zA-Z0-9._]+$/, { message: 'Username hanya boleh huruf, angka, underscore, dan titik.' })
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
