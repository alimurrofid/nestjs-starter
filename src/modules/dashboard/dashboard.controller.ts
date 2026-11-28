import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import {
  DashboardService,
  DashboardSummarySchema,
} from './dashboard.service.js';

@ApiTags('dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  @RequirePermissions('dashboard.view')
  @ResponseMessage('Ringkasan dashboard.')
  @ApiEndpoint({
    summary: 'Ringkasan data dashboard',
    description: 'Ringkasan jumlah data dashboard.',
    response: DashboardSummarySchema,
  })
  summary() {
    return this.dashboard.summary();
  }
}
