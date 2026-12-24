import {
  ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  BusinessException,
  type ErrorCode,
} from '../errors/business.exception.js';
import { pgErrorCode } from '../errors/pg-error.js';
import { sanitizeRequestId } from '../request-context/request-id.js';

const PG_VALIDATION_CODES = new Set([
  '23514', // check_violation
  '22P02', // invalid_text_representation
  '22003', // numeric_value_out_of_range
  '22007', // invalid_datetime_format
  '22008', // datetime_field_overflow
  '42883', // undefined_function (operator type mismatch)
]);

const BAD_REQUEST_MESSAGE = 'Invalid request format.';
const PAYLOAD_TOO_LARGE_MESSAGE = 'Request payload is too large.';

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
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return 'PAYLOAD_TOO_LARGE';
    case HttpStatus.SERVICE_UNAVAILABLE:
      return 'SERVICE_UNAVAILABLE';
    case HttpStatus.UNPROCESSABLE_ENTITY:
    case HttpStatus.BAD_REQUEST:
      return 'VALIDATION_ERROR';
    default:
      if (status >= 400 && status < 500) {
        return 'VALIDATION_ERROR';
      }
      return 'INTERNAL_ERROR';
  }
}

/** Detects body-parser and other library errors that expose `status`/`statusCode`. */
function httpErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const record = error as { status?: unknown; statusCode?: unknown };
  for (const candidate of [record.statusCode, record.status]) {
    if (
      typeof candidate === 'number' &&
      Number.isInteger(candidate) &&
      candidate >= 400 &&
      candidate < 600
    ) {
      return candidate;
    }
  }
  return undefined;
}

function safeHttpMessage(status: number): string {
  switch (status) {
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return PAYLOAD_TOO_LARGE_MESSAGE;
    case HttpStatus.BAD_REQUEST:
      return BAD_REQUEST_MESSAGE;
    case HttpStatus.UNAUTHORIZED:
      return 'Unauthenticated.';
    case HttpStatus.FORBIDDEN:
      return 'Forbidden.';
    case HttpStatus.NOT_FOUND:
      return 'Resource not found.';
    case HttpStatus.REQUEST_TIMEOUT:
      return 'Request timed out.';
    case HttpStatus.CONFLICT:
      return 'Request conflicted with current state.';
    case HttpStatus.UNSUPPORTED_MEDIA_TYPE:
      return 'Unsupported media type.';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'Too many requests. Please try again later.';
    case HttpStatus.SERVICE_UNAVAILABLE:
      return 'Service is currently unavailable.';
    default:
      return status >= 400 && status < 500
        ? 'Invalid request.'
        : 'An internal server error occurred.';
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<
      Request & { requestId?: string; user?: { id: number } }
    >();

    if (response.headersSent) {
      return;
    }

    const requestId = sanitizeRequestId(
      request.requestId ?? request.headers['x-request-id'],
    );

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ErrorCode = 'INTERNAL_ERROR';
    let message = 'An internal server error occurred.';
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
      if (
        status === HttpStatus.PAYLOAD_TOO_LARGE ||
        status === HttpStatus.BAD_REQUEST ||
        status === HttpStatus.TOO_MANY_REQUESTS
      ) {
        // Body-parser/throttler messages can include raw request fragments or framework class names.
        message = safeHttpMessage(status);
      } else if (typeof body === 'string') {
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
        message = 'Value is already in use.';
      } else if (pgCode === '23503') {
        status = HttpStatus.CONFLICT;
        code = 'CONFLICT';
        message = 'Record is still referenced by another resource.';
      } else if (pgCode === '40P01' || pgCode === '40001') {
        status = HttpStatus.CONFLICT;
        code = 'CONFLICT';
        message =
          'Request conflicted with a concurrent update. Please try again.';
      } else if (pgCode && PG_VALIDATION_CODES.has(pgCode)) {
        status = HttpStatus.UNPROCESSABLE_ENTITY;
        code = 'VALIDATION_ERROR';
        message = 'Invalid data.';
      } else {
        const fallbackStatus = httpErrorStatus(exception);
        if (fallbackStatus !== undefined) {
          status = fallbackStatus;
          code = codeForStatus(status);
          message = safeHttpMessage(status);
        }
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

    // @nestjs/throttler suffixes named throttlers (e.g. Retry-After-read).
    // The contract requires a plain Retry-After header on every 429.
    if (
      status === HttpStatus.TOO_MANY_REQUESTS &&
      !response.getHeader('Retry-After')
    ) {
      const headerNames = response.getHeaderNames?.() ?? [];
      const suffixed = headerNames.find((name) => /^retry-after-/i.test(name));
      const retryAfter = suffixed
        ? response.getHeader(suffixed)
        : response.getHeader('Retry-After-read');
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
