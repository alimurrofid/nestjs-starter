import { HttpException, HttpStatus, type ArgumentsHost } from '@nestjs/common';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { BusinessException } from '../errors/business.exception.js';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function createHost(
  headers: Record<string, string | string[] | undefined> = {},
  responseHeaders: Record<string, string> = {},
  requestOverrides: Record<string, unknown> = {},
) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const setHeader = vi.fn();
  const getHeader = vi.fn((name: string) => {
    const key = Object.keys(responseHeaders).find(
      (k) => k.toLowerCase() === name.toLowerCase(),
    );
    return key ? responseHeaders[key] : undefined;
  });
  const getHeaderNames = vi.fn(() => Object.keys(responseHeaders));
  const response = {
    headersSent: false,
    status,
    setHeader,
    getHeader,
    getHeaderNames,
  };
  const request = {
    headers,
    method: 'GET',
    originalUrl: '/api/test',
    ...requestOverrides,
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;

  return { host, response, status, json, setHeader };
}

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();
  const loggerError = vi
    .spyOn(
      (
        filter as unknown as {
          logger: { error: (...args: unknown[]) => void };
        }
      ).logger,
      'error',
    )
    .mockImplementation(() => undefined);

  afterAll(() => {
    loggerError.mockRestore();
  });

  it('replaces invalid X-Request-ID values containing CRLF or disallowed chars with a UUID', () => {
    const { host, json } = createHost({
      'x-request-id': 'req-123\r\nX-Injected: bad',
    });

    filter.catch(BusinessException.notFound('Not found.'), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        code: 'NOT_FOUND',
        request_id: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
        ),
      }),
    );
  });

  it('maps PostgreSQL deadlock and serialization errors 40P01 and 40001 to 409 CONFLICT', () => {
    for (const code of ['40P01', '40001']) {
      const { host, status, json } = createHost();
      filter.catch({ code }, host);
      expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          code: 'CONFLICT',
        }),
      );
    }
  });

  it('maps non-HttpException 4xx library errors (e.g. 415, 408) to 4xx instead of INTERNAL_ERROR', () => {
    const unsupported = createHost();
    filter.catch(
      { statusCode: 415, message: 'unsupported charset' },
      unsupported.host,
    );
    expect(unsupported.status).toHaveBeenCalledWith(415);
    expect(unsupported.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: 'Unsupported media type.',
      }),
    );

    const timeout = createHost();
    filter.catch({ status: 408, message: 'request timeout' }, timeout.host);
    expect(timeout.status).toHaveBeenCalledWith(408);
    expect(timeout.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: 'Request timed out.',
      }),
    );
  });

  it('maps PostgreSQL datetime errors 22007 and 22008 to 422 VALIDATION_ERROR', () => {
    for (const code of ['22007', '22008']) {
      const { host, status, json } = createHost();
      filter.catch({ code }, host);
      expect(status).toHaveBeenCalledWith(HttpStatus.UNPROCESSABLE_ENTITY);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          code: 'VALIDATION_ERROR',
        }),
      );
    }
  });

  it('forwards Retry-After on 429 when named throttler set retry-after-* header', () => {
    const { host, status, setHeader } = createHost(
      {},
      { 'retry-after-login': '45' },
    );

    filter.catch(
      new HttpException('Too Many Requests', HttpStatus.TOO_MANY_REQUESTS),
      host,
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.TOO_MANY_REQUESTS);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '45');
  });

  it('sanitizes throttler exception messages on 429 responses', () => {
    const { host, status, json } = createHost();
    filter.catch(
      new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: 'ThrottlerException: Too Many Requests',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      ),
      host,
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.TOO_MANY_REQUESTS);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please try again later.',
      }),
    );
  });

  it('never echoes body-parser messages for malformed JSON', () => {
    const { host, status, json } = createHost();
    filter.catch(
      new HttpException(
        {
          statusCode: 400,
          message: 'Unexpected token \'}\', "{\\"a\\":}" is not valid JSON',
        },
        400,
      ),
      host,
    );

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: 'Invalid request format.',
      }),
    );
  });

  it('maps payload-too-large errors to a stable code and generic message', () => {
    const { host, status, json } = createHost();
    filter.catch(new HttpException('request entity too large', 413), host);

    expect(status).toHaveBeenCalledWith(413);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload is too large.',
      }),
    );
  });

  it('handles library errors that expose statusCode without HttpException', () => {
    const { host, status, json } = createHost();
    filter.catch({ statusCode: 413, message: 'payload too large' }, host);

    expect(status).toHaveBeenCalledWith(413);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload is too large.',
      }),
    );
  });

  it('maps PostgreSQL unique and foreign-key violations to 409 CONFLICT', () => {
    for (const [code, message] of [
      ['23505', 'Value is already in use.'],
      ['23503', 'Record is still referenced by another resource.'],
    ] as const) {
      const { host, status, json } = createHost();
      filter.catch({ code }, host);
      expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          code: 'CONFLICT',
          message,
        }),
      );
    }
  });

  it('maps PostgreSQL check, input, numeric-range, and operator errors to 422', () => {
    for (const code of ['23514', '22P02', '22003', '42883']) {
      const { host, status, json } = createHost();
      filter.catch({ code }, host);
      expect(status).toHaveBeenCalledWith(HttpStatus.UNPROCESSABLE_ENTITY);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          code: 'VALIDATION_ERROR',
          message: 'Invalid data.',
        }),
      );
    }
  });

  it('detects PostgreSQL error codes nested in cause chains and ignores cycles', () => {
    const cyclic: { cause?: unknown } = {};
    cyclic.cause = cyclic;
    const cyclicHost = createHost();
    filter.catch(cyclic, cyclicHost.host);
    expect(cyclicHost.status).toHaveBeenCalledWith(500);
    expect(cyclicHost.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'INTERNAL_ERROR' }),
    );

    const nested = createHost();
    filter.catch(
      { cause: { cause: { code: '23505' } }, code: 'not-a-pg-code' },
      nested.host,
    );
    expect(nested.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
  });

  it('returns 500 INTERNAL_ERROR for unknown errors without leaking details', () => {
    loggerError.mockClear();
    const { host, status, json, setHeader } = createHost(
      { 'x-request-id': 'req-valid_123' },
      {},
      { user: { id: 9 } },
    );

    filter.catch(new Error('secret database password leaked'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(setHeader).toHaveBeenCalledWith('X-Request-ID', 'req-valid_123');
    expect(json).toHaveBeenCalledWith({
      success: false,
      message: 'An internal server error occurred.',
      code: 'INTERNAL_ERROR',
      request_id: 'req-valid_123',
      timestamp: expect.any(String),
    });
    expect(loggerError).toHaveBeenCalled();
  });

  it('does nothing when response headers were already sent', () => {
    const { host, status, json } = createHost();
    const response = host.switchToHttp().getResponse() as unknown as {
      headersSent: boolean;
    };
    response.headersSent = true;

    filter.catch(new Error('late'), host);

    expect(status).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
  });

  it('forwards BusinessException errors, headers, and custom codes', () => {
    const { host, status, json, setHeader } = createHost();
    filter.catch(
      new BusinessException({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Denied.',
        errors: { field: ['bad'] },
        headers: { 'X-Custom': 'yes' },
      }),
      host,
    );

    expect(status).toHaveBeenCalledWith(403);
    expect(setHeader).toHaveBeenCalledWith('X-Custom', 'yes');
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: 'Denied.',
        code: 'FORBIDDEN',
        errors: { field: ['bad'] },
      }),
    );
  });

  it('maps HttpException string and array messages safely', () => {
    const stringHost = createHost();
    filter.catch(new HttpException('Custom message', 404), stringHost.host);
    expect(stringHost.status).toHaveBeenCalledWith(404);
    expect(stringHost.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'NOT_FOUND', message: 'Custom message' }),
    );

    const arrayHost = createHost();
    filter.catch(
      new HttpException({ message: ['first', 'second'] }, 403),
      arrayHost.host,
    );
    expect(arrayHost.status).toHaveBeenCalledWith(403);
    expect(arrayHost.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'FORBIDDEN',
        message: 'first, second',
      }),
    );

    const fallbackHost = createHost();
    filter.catch(
      new HttpException({ statusCode: 503, error: 'Unavailable' }, 503),
      fallbackHost.host,
    );
    expect(fallbackHost.status).toHaveBeenCalledWith(503);
    expect(fallbackHost.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'SERVICE_UNAVAILABLE',
        message: 'Http Exception',
      }),
    );
  });

  it('maps other HTTP status codes with stable code and safe messages', () => {
    const cases: [number, string, string][] = [
      [401, 'UNAUTHENTICATED', 'Unauthenticated.'],
      [403, 'FORBIDDEN', 'Forbidden.'],
      [404, 'NOT_FOUND', 'Resource not found.'],
      [409, 'CONFLICT', 'Request conflicted with current state.'],
      [418, 'VALIDATION_ERROR', 'Invalid request.'],
      [500, 'INTERNAL_ERROR', 'An internal server error occurred.'],
      [503, 'SERVICE_UNAVAILABLE', 'Service is currently unavailable.'],
    ];
    for (const [statusCode, code, message] of cases) {
      const { host, status, json } = createHost();
      filter.catch({ statusCode, message: 'raw' }, host);
      expect(status).toHaveBeenCalledWith(statusCode);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({ code, message }),
      );
    }
  });

  it('does not duplicate Retry-After when already present and ignores invalid library statuses', () => {
    const existing = createHost({}, { 'Retry-After': '30' });
    filter.catch(
      new HttpException('Too Many Requests', HttpStatus.TOO_MANY_REQUESTS),
      existing.host,
    );
    expect(existing.setHeader).not.toHaveBeenCalledWith(
      'Retry-After',
      expect.anything(),
    );

    const invalidStatus = createHost();
    filter.catch({ status: 399 }, invalidStatus.host);
    expect(invalidStatus.status).toHaveBeenCalledWith(500);
    expect(invalidStatus.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'INTERNAL_ERROR' }),
    );

    const primitiveError = createHost();
    filter.catch('unexpected string error', primitiveError.host);
    expect(primitiveError.status).toHaveBeenCalledWith(500);
    expect(primitiveError.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'INTERNAL_ERROR' }),
    );
  });
});
