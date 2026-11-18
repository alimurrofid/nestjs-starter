import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator.js';
import { DatabaseService } from '../../database/database.service.js';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Public()
  @Get()
  @ApiOperation({ operationId: 'health.check' })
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
