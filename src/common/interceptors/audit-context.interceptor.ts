import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Observable } from 'rxjs';

export type RequestWithAuditHandler = Request & {
  auditHandler?: string;
};

/**
 * Records the controller and handler name on the active request so audit
 * entries can include a Laravel-style `Controller@function` label.
 */
@Injectable()
export class AuditContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() === 'http') {
      const request = context
        .switchToHttp()
        .getRequest<RequestWithAuditHandler>();
      const controller = context.getClass()?.name ?? 'Controller';
      const handler = context.getHandler()?.name ?? 'handler';
      request.auditHandler = `${controller}@${handler}`;
    }

    return next.handle();
  }
}
