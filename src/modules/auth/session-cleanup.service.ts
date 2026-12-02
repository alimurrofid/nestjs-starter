import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { SessionService } from './session.service.js';

const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Single-instance cleanup loop for expired/revoked sessions. A cron job or
 * platform scheduler can call `SessionService.deleteExpiredSessions()` instead
 * when the API runs in multiple replicas.
 */
@Injectable()
export class SessionCleanupService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(SessionCleanupService.name);
  private timer?: ReturnType<typeof setInterval>;

  constructor(private readonly sessions: SessionService) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      void this.run();
    }, CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  async run(): Promise<void> {
    try {
      const deleted = await this.sessions.deleteExpiredSessions();
      if (deleted > 0) {
        this.logger.log(`Deleted ${deleted} expired/revoked sessions.`);
      }
    } catch (error) {
      this.logger.warn(
        `Failed to clean up sessions: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
