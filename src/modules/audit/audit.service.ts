import { appendFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import type { Request } from 'express';
import { env } from '../../config/env.js';
import { requestContext } from '../../common/request-context/request-context.js';
import { formatDateInTimeZone } from '../../common/utils/time-zone.js';

export interface AuditEvent {
  actorUserId?: number | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  before?: unknown;
  after?: unknown;
  request?: Request;
  /** Optional explicit handler override, e.g. `ProductsController@create`. */
  handler?: string;
}

interface AuditLogEntry {
  timestamp: string;
  level: 'info';
  handler: string;
  action: string;
  actor_user_id: number | null;
  entity_type: string;
  entity_id: string | null;
  before: unknown;
  after: unknown;
  request_id: string | null;
  ip: string | null;
  user_agent: string | null;
}

type RequestWithAuditContext = Request & {
  requestId?: string;
  auditHandler?: string;
};

const SENSITIVE_KEY_RE =
  /^(password|new_?password|password_?hash|password_?confirmation|current_?password|refresh_?token|refresh_?token_?hash|access_?token|csrf_?token|cookie|cookies|secret|token|api_?key|authorization)$/i;

function redactValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    const items = value.map((item) => redactValue(item, seen));
    seen.delete(value);
    return items;
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY_RE.test(key)
      ? '[REDACTED]'
      : redactValue(entry, seen);
  }
  seen.delete(value);
  return out;
}

@Injectable()
export class AuditService implements OnApplicationShutdown {
  private readonly logger = new Logger(AuditService.name);
  private readonly directory = resolve(process.cwd(), env.AUDIT_LOG_DIR);
  private readonly retentionDays = env.AUDIT_LOG_RETENTION_DAYS;
  private writeQueue: Promise<void> = Promise.resolve();
  private currentFileName: string | null = null;

  async record(event: AuditEvent): Promise<void> {
    const request = (event.request ?? requestContext.getStore()) as
      RequestWithAuditContext | undefined;

    const entry: AuditLogEntry = {
      timestamp: new Date().toISOString(),
      level: 'info',
      handler:
        event.handler ?? request?.auditHandler ?? `System@${event.action}`,
      action: event.action,
      actor_user_id: event.actorUserId ?? null,
      entity_type: event.entityType,
      entity_id:
        event.entityId === null || event.entityId === undefined
          ? null
          : String(event.entityId),
      before: redactValue(event.before ?? null),
      after: redactValue(event.after ?? null),
      request_id: request?.requestId ?? null,
      ip: request?.ip ?? null,
      user_agent: request?.get?.('user-agent') ?? null,
    };

    this.writeQueue = this.writeQueue
      .then(() => this.write(entry))
      .catch((error: unknown) => {
        // Audit must not turn a successful business operation into a failure.
        this.logger.warn(`Failed to write audit log: ${String(error)}`);
      });

    await this.writeQueue;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.writeQueue;
  }

  private async write(entry: AuditLogEntry): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const fileName = `audit-${formatDateInTimeZone(new Date(entry.timestamp), env.APP_TIME_ZONE)}.log`;

    if (this.currentFileName !== fileName) {
      this.currentFileName = fileName;
      await this.removeExpiredFiles();
    }

    const message = `[${entry.timestamp}] ${env.NODE_ENV}.INFO: ${entry.handler} ${entry.action}`;
    await appendFile(
      join(this.directory, fileName),
      `${message} ${JSON.stringify(entry)}\n`,
      'utf8',
    );
  }

  private async removeExpiredFiles(): Promise<void> {
    const cutoffDate = formatDateInTimeZone(
      new Date(Date.now() - this.retentionDays * 24 * 60 * 60 * 1000),
      env.APP_TIME_ZONE,
    );
    const files = await readdir(this.directory).catch(() => [] as string[]);

    await Promise.all(
      files
        .filter((file) => /^audit-\d{4}-\d{2}-\d{2}\.log$/.test(file))
        .map(async (file) => {
          const datePart = file.slice('audit-'.length, 'audit-'.length + 10);
          if (datePart < cutoffDate) {
            await unlink(join(this.directory, file)).catch(() => undefined);
          }
        }),
    );
  }
}
