import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const MAX_PAGE = 1_000_000;

function toOptionalInt(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : value;
  }
  return value;
}

function emptyTrimToUndefined(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

export class DataTableQueryDto {
  @ApiPropertyOptional({
    description: 'Nomor halaman (mulai dari 1).',
    type: 'integer',
    minimum: 1,
    maximum: MAX_PAGE,
    default: 1,
  })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page: number = 1;

  @ApiPropertyOptional({
    description: 'Jumlah baris per halaman.',
    type: 'integer',
    enum: [10, 20, 50, 100],
    default: 10,
  })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsIn([10, 20, 50, 100])
  per_page: number = 10;

  @ApiPropertyOptional({
    description: 'Kata kunci pencarian teks bebas pada kolom searchable.',
    maxLength: 100,
  })
  @IsOptional()
  @Transform(({ value }) => emptyTrimToUndefined(value))
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    description: 'Nama kolom pengurutan (harus ada di allowlist resource).',
    maxLength: 64,
  })
  @IsOptional()
  @Transform(({ value }) => emptyTrimToUndefined(value))
  @IsString()
  @MaxLength(64)
  sort?: string;

  @ApiPropertyOptional({
    description: 'Arah pengurutan.',
    enum: ['asc', 'desc'],
  })
  @IsOptional()
  @Transform(({ value }) => emptyTrimToUndefined(value))
  @IsIn(['asc', 'desc'])
  dir?: 'asc' | 'desc';

  @ApiPropertyOptional({
    description:
      'JSON array filter kolom: [{"id":"field","value":...}] (maksimal 8 KB).',
    maxLength: 8192,
  })
  @IsOptional()
  @Transform(({ value }) => emptyTrimToUndefined(value))
  @IsString()
  @MaxLength(8192)
  filters?: string;
}
