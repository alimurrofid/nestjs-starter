import { HttpException, HttpStatus, type ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { BusinessException } from '../errors/business.exception.js';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function createHost(
  headers: Record<string, string | string[] | undefined> = {},
  responseHeaders: Record<string, string> = {},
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
    originalUrl: '/api/v1/test',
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

  it('sanitizes control characters from fallback X-Request-ID', () => {
    const { host, json } = createHost({
      'x-request-id': 'req-123\r\nX-Injected: bad',
    });

    filter.catch(BusinessException.notFound('Tidak ada.'), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        code: 'NOT_FOUND',
        request_id: 'req-123X-Injected: bad',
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
    const { host, status, setHeader } = createHost({}, { 'retry-after-login': '45' });

    filter.catch(new HttpException('Too Many Requests', HttpStatus.TOO_MANY_REQUESTS), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.TOO_MANY_REQUESTS);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '45');
  });
});
