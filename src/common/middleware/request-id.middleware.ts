import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { requestContext } from '../request-context/request-context.js';
import { sanitizeRequestId } from '../request-context/request-id.js';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction): void {
    const requestId = sanitizeRequestId(request.headers['x-request-id']);

    (request as Request & { requestId: string }).requestId = requestId;
    response.setHeader('X-Request-ID', requestId);
    requestContext.run(request, next);
  }
}
