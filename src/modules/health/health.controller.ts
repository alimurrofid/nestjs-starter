import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Public } from '../../common/decorators/public.decorator.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { DatabaseService } from '../../database/database.service.js';

export const HealthStatusSchema = z
  .object({
    status: z.literal('ok').meta({ example: 'ok' }),
  })
  .meta({ id: 'HealthStatus' });

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Public()
  @Get()
  @ApiEndpoint({
    summary: 'Cek kesehatan aplikasi',
    description: 'Aplikasi dan database sehat.',
    response: HealthStatusSchema,
  })
  async check() {
    try {
      await this.database.ping();
    } catch {
      throw new ServiceUnavailableException({
        success: false,
        message: 'Database tidak tersedia.',
        code: 'SERVICE_UNAVAILABLE',
      });
    }
    return { status: 'ok' };
  }
}
