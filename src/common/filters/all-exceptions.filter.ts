import {
  ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { BusinessException, type ErrorCode } from '../errors/business.exception.js';
import { pgErrorCode } from '../errors/pg-error.js';

function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case HttpStatus.UNAUTHORIZED:
      return 'UNAUTHENTICATED';
    case HttpStatus.FORBIDDEN:
      return 'FORBIDDEN';
    case HttpStatus.NOT_FOUND:
      return 'NOT_FOUND';
    case HttpStatus.CONFLICT:
      return 'CONFLICT';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'RATE_LIMITED';
    case HttpStatus.SERVICE_UNAVAILABLE:
      return 'SERVICE_UNAVAILABLE';
    case HttpStatus.UNPROCESSABLE_ENTITY:
    case HttpStatus.BAD_REQUEST:
      return 'VALIDATION_ERROR';
    default:
      return 'INTERNAL_ERROR';
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request & { requestId?: string; user?: { id: number } }>();

    if (response.headersSent) {
      return;
    }

    const requestId =
      request.requestId ??
      (typeof request.headers['x-request-id'] === 'string'
        ? request.headers['x-request-id']
        : randomUUID());

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ErrorCode = 'INTERNAL_ERROR';
    let message = 'Terjadi kesalahan pada server.';
    let errors: Record<string, string[]> | undefined;
    let headers: Record<string, string> | undefined;

    if (exception instanceof BusinessException) {
      status = exception.status;
      code = exception.code;
      message = exception.message;
      errors = exception.errors;
      headers = exception.headers;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = codeForStatus(status);
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const record = body as Record<string, unknown>;
        const rawMessage = record.message;
        message = Array.isArray(rawMessage)
          ? rawMessage.join(', ')
          : typeof rawMessage === 'string'
            ? rawMessage
            : exception.message;
      }
    } else {
      const pgCode = pgErrorCode(exception);
      if (pgCode === '23505') {
        status = HttpStatus.CONFLICT;
        code = 'CONFLICT';
        message = 'Data sudah digunakan.';
      } else if (pgCode === '23503') {
        status = HttpStatus.CONFLICT;
        code = 'CONFLICT';
        message = 'Data masih dipakai oleh resource lain.';
      } else if (
        pgCode === '23514' ||
        pgCode === '22P02' ||
        pgCode === '22003' ||
        pgCode === '42883'
      ) {
        status = HttpStatus.UNPROCESSABLE_ENTITY;
        code = 'VALIDATION_ERROR';
        message = 'Data tidak valid.';
      }
    }

    if (status >= 500) {
      this.logger.error(
        `${request.method} ${request.originalUrl ?? request.url} [${requestId}] user=${request.user?.id ?? '-'}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    if (headers) {
      for (const [name, value] of Object.entries(headers)) {
        response.setHeader(name, value);
      }
    }

    // @nestjs/throttler suffixes the throttler name (e.g. Retry-After-read).
    // The contract requires a plain Retry-After header on every 429.
    if (status === HttpStatus.TOO_MANY_REQUESTS && !response.getHeader('Retry-After')) {
      const retryAfter = response.getHeader('Retry-After-read');
      if (retryAfter !== undefined) {
        response.setHeader('Retry-After', retryAfter);
      }
    }

    response.setHeader('X-Request-ID', requestId);

    response.status(status).json({
      success: false,
      message,
      code,
      ...(errors ? { errors } : {}),
      request_id: requestId,
      timestamp: new Date().toISOString(),
    });
  }
}
