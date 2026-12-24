import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { z } from 'zod';
import { Public } from '../../common/decorators/public.decorator.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { HealthService, type HealthStatus } from './health.service.js';

export const HealthStatusSchema = z
  .object({
    status: z.literal('ok').meta({ example: 'ok' }),
  })
  .meta({ id: 'HealthStatus' });

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Public()
  @SkipThrottle({ default: true, read: true })
  @Get()
  @ApiEndpoint({
    summary: 'Check application health',
    description: 'Application and database are healthy.',
    response: HealthStatusSchema,
  })
  check(): Promise<HealthStatus> {
    return this.health.check();
  }
}
