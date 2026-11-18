import { randomUUID } from 'node:crypto';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction): void {
    const incoming = request.headers['x-request-id'];
    const requestId =
      (typeof incoming === 'string' && incoming.trim().slice(0, 100)) ||
      randomUUID();

    (request as Request & { requestId: string }).requestId = requestId;
    response.setHeader('X-Request-ID', requestId);
    next();
  }
}
