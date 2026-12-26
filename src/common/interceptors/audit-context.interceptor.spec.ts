import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  AuditContextInterceptor,
  type RequestWithAuditHandler,
} from './audit-context.interceptor.js';

class ProductsController {}
function createProduct() {}

function httpContext(request: RequestWithAuditHandler): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => request,
    }),
    getClass: () => ProductsController,
    getHandler: () => createProduct,
  } as unknown as ExecutionContext;
}

describe('AuditContextInterceptor', () => {
  it('sets Controller@handler on the HTTP request and passes the response through', async () => {
    const interceptor = new AuditContextInterceptor();
    const request = {} as RequestWithAuditHandler;
    const next: CallHandler = { handle: vi.fn(() => of('value')) };

    const result = await lastValueFrom(
      interceptor.intercept(httpContext(request), next),
    );

    expect(request.auditHandler).toBe('ProductsController@createProduct');
    expect(result).toBe('value');
    expect(next.handle).toHaveBeenCalledTimes(1);
  });

  it('falls back when controller or handler names are missing', async () => {
    const interceptor = new AuditContextInterceptor();
    const request = {} as RequestWithAuditHandler;
    const context = {
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => request }),
      getClass: () => undefined,
      getHandler: () => undefined,
    } as unknown as ExecutionContext;

    await lastValueFrom(
      interceptor.intercept(context, { handle: () => of(undefined) }),
    );

    expect(request.auditHandler).toBe('Controller@handler');
  });

  it('leaves non-HTTP contexts untouched', async () => {
    const interceptor = new AuditContextInterceptor();
    const switchToHttp = vi.fn();
    const context = {
      getType: () => 'rpc',
      switchToHttp,
    } as unknown as ExecutionContext;

    const result = await lastValueFrom(
      interceptor.intercept(context, { handle: () => of('rpc') }),
    );

    expect(result).toBe('rpc');
    expect(switchToHttp).not.toHaveBeenCalled();
  });
});
