import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
} from 'class-validator';

export class SetRolePermissionsDto {
  @IsArray()
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsInt({ each: true })
  permissions!: number[];
}

export class SetUserAccessDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsInt({ each: true })
  roles!: number[];

  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsInt({ each: true })
  direct_permissions!: number[];
}

