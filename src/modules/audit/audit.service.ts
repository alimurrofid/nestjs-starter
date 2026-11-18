import { Injectable, Logger } from '@nestjs/common';
import type { Request } from 'express';
import { DatabaseService } from '../../database/database.service.js';
import { auditLogs } from '../../database/schema/index.js';

export interface AuditEvent {
  actorUserId?: number | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  before?: unknown;
  after?: unknown;
  request?: Request;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly database: DatabaseService) {}

  async record(event: AuditEvent): Promise<void> {
    try {
      await this.database.db.insert(auditLogs).values({
        actorUserId: event.actorUserId ?? null,
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId === null || event.entityId === undefined ? null : String(event.entityId),
        before: event.before ?? null,
        after: event.after ?? null,
        ipAddress: event.request?.ip ?? null,
        userAgent: event.request?.get('user-agent') ?? null,
        requestId:
          (event.request as (Request & { requestId?: string }) | undefined)?.requestId ?? null,
      });
    } catch (error) {
      // Audit must not turn a successful business operation into a failure.
      this.logger.warn(`Failed to write audit log: ${String(error)}`);
    }
  }
}
