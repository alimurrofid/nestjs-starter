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

const CODE_PATTERN = /^[a-z0-9._-]+$/;

export class CreatePermissionDto {
  @IsString()
  @IsNotEmpty()
  @Length(3, 100)
  @Matches(CODE_PATTERN, {
    message: 'Code hanya boleh huruf kecil, angka, underscore, titik, dan strip.',
  })
  code!: string;

  @IsString()
  @IsNotEmpty()
  @Length(1, 150)
  name!: string;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  group_name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 2000)
  description?: string;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

export class UpdatePermissionDto {
  @IsOptional()
  @IsString()
  @Length(1, 150)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  group_name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 2000)
  description?: string;

  @IsOptional()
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
