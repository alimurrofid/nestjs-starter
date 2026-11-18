import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  HttpStatus,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { map, type Observable } from 'rxjs';
import { RESPONSE_MESSAGE_KEY } from '../decorators/response-message.decorator.js';
import type { PaginationMeta } from '../http/api-response.js';
import { paginationMeta } from '../http/api-response.js';

interface PaginatedResult<T> {
  rows: T[];
  total: number;
  page: number;
  perPage: number;
}

function isPaginatedResult(value: unknown): value is PaginatedResult<unknown> {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    Array.isArray(record.rows) &&
    typeof record.total === 'number' &&
    typeof record.page === 'number' &&
    typeof record.perPage === 'number'
  );
}

function defaultMessage(status: number, method: string): string {
  if (method === 'POST' && status === HttpStatus.CREATED) {
    return 'Data berhasil dibuat.';
  }
  if (method === 'DELETE') {
    return 'Data berhasil dihapus.';
  }
  return 'OK';
}

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const status = response.statusCode;

    if (status === HttpStatus.NO_CONTENT) {
      return next.handle();
    }

    const message =
      this.reflector.getAllAndOverride<string>(RESPONSE_MESSAGE_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? defaultMessage(status, request.method);

    return next.handle().pipe(
      map((data: unknown) => {
        if (data === undefined || data === null) {
          return data;
        }
        if (isPaginatedResult(data)) {
          const meta: PaginationMeta = paginationMeta(
            data.total,
            data.page,
            data.perPage,
          );
          return { success: true, message, data: data.rows, meta };
        }
        return { success: true, message, data };
      }),
    );
  }
}
