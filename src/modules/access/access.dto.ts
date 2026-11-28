import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  Max,
  Min,
} from 'class-validator';

const MAX_PG_BIGINT_SAFE = Number.MAX_SAFE_INTEGER;

export class SetRolePermissionsDto {
  @IsArray()
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(MAX_PG_BIGINT_SAFE, { each: true })
  permissions!: number[];
}

export class SetUserAccessDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(MAX_PG_BIGINT_SAFE, { each: true })
  roles!: number[];

  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(MAX_PG_BIGINT_SAFE, { each: true })
  direct_permissions!: number[];
}

