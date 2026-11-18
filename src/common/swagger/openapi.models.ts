import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PaginationMeta {
  @ApiProperty({ example: 1, description: 'Halaman saat ini.' })
  current_page!: number;

  @ApiProperty({ example: 10, description: 'Halaman terakhir (0 jika tidak ada data).' })
  last_page!: number;

  @ApiProperty({ example: 10 })
  per_page!: number;

  @ApiProperty({ example: 100 })
  total!: number;
}

export class ErrorResponse {
  @ApiProperty({ example: false })
  success!: boolean;

  @ApiProperty({ example: 'Validasi gagal.' })
  message!: string;

  @ApiProperty({
    example: 'VALIDATION_ERROR',
    enum: [
      'UNAUTHENTICATED',
      'FORBIDDEN',
      'NOT_FOUND',
      'CONFLICT',
      'VALIDATION_ERROR',
      'CSRF_INVALID',
      'RATE_LIMITED',
      'INTERNAL_ERROR',
      'SERVICE_UNAVAILABLE',
    ],
  })
  code!: string;

  @ApiPropertyOptional({
    description: 'Detail error per field.',
    type: 'object',
    additionalProperties: { type: 'array', items: { type: 'string' } },
    example: { name: ['name harus berupa string'] },
  })
  errors?: Record<string, string[]>;

  @ApiProperty({ example: '7f3a0d1e-2b3e-4c5d-9e6f-8a9b0c1d2e3f' })
  request_id!: string;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  timestamp!: string;
}
