import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';

export interface HealthStatus {
  status: 'ok';
}

@Injectable()
export class HealthService {
  constructor(private readonly database: DatabaseService) {}

  async check(): Promise<HealthStatus> {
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
