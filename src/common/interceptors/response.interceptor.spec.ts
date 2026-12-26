import type { CallHandler, ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { RESPONSE_MESSAGE_KEY } from '../decorators/response-message.decorator.js';
import { ResponseInterceptor } from './response.interceptor.js';

class ControllerStub {}
function handlerStub() {}

function makeContext(options: {
  method?: string;
  statusCode?: number;
}): ExecutionContext {
  const request = { method: options.method ?? 'GET' };
  const response = { statusCode: options.statusCode ?? 200 };
  return {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
    getHandler: () => handlerStub,
    getClass: () => ControllerStub,
  } as unknown as ExecutionContext;
}

function makeInterceptor(message?: string) {
  const reflector = {
    getAllAndOverride: vi.fn((key: string) =>
      key === RESPONSE_MESSAGE_KEY ? message : undefined,
    ),
  } as unknown as Reflector;
  return { interceptor: new ResponseInterceptor(reflector), reflector };
}

function callHandler(value: unknown): CallHandler {
  return { handle: vi.fn(() => of(value)) };
}

async function run(
  interceptor: ReturnType<typeof makeInterceptor>['interceptor'],
  context: ExecutionContext,
  value: unknown,
): Promise<unknown> {
  const next = callHandler(value);
  return lastValueFrom(interceptor.intercept(context, next));
}

describe('ResponseInterceptor', () => {
  it('wraps object responses in the success envelope with a resolved message', async () => {
    const { interceptor, reflector } = makeInterceptor('Products listed.');
    const result = await run(
      interceptor,
      makeContext({ method: 'GET', statusCode: 200 }),
      { id: 1 },
    );

    expect(result).toEqual({
      success: true,
      message: 'Products listed.',
      data: { id: 1 },
    });
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(
      RESPONSE_MESSAGE_KEY,
      [handlerStub, ControllerStub],
    );
  });

  it('wraps paginated results and computes pagination meta', async () => {
    const { interceptor } = makeInterceptor('Products listed.');
    const result = await run(interceptor, makeContext({}), {
      rows: [{ id: 1 }, { id: 2 }],
      total: 25,
      page: 2,
      perPage: 10,
    });

    expect(result).toEqual({
      success: true,
      message: 'Products listed.',
      data: [{ id: 1 }, { id: 2 }],
      meta: {
        current_page: 2,
        last_page: 3,
        per_page: 10,
        total: 25,
      },
    });
  });

  it('uses default messages for created, deleted, and generic responses', async () => {
    const { interceptor } = makeInterceptor();
    const created = await run(
      interceptor,
      makeContext({ method: 'POST', statusCode: 201 }),
      { id: 1 },
    );
    expect(created).toMatchObject({ message: 'Created successfully.' });

    const deleted = await run(
      interceptor,
      makeContext({ method: 'DELETE', statusCode: 200 }),
      { deleted: 1 },
    );
    expect(deleted).toMatchObject({ message: 'Deleted successfully.' });

    const generic = await run(
      interceptor,
      makeContext({ method: 'POST', statusCode: 200 }),
      { ok: true },
    );
    expect(generic).toMatchObject({ message: 'OK' });
  });

  it('does not envelope null or undefined data', async () => {
    const { interceptor } = makeInterceptor('Message');
    await expect(
      run(interceptor, makeContext({}), undefined),
    ).resolves.toBeUndefined();
    await expect(run(interceptor, makeContext({}), null)).resolves.toBeNull();
  });

  it('passes 204 responses through without wrapping', async () => {
    const { interceptor, reflector } = makeInterceptor('Ignored');
    const next = callHandler(undefined);
    const result = await lastValueFrom(
      interceptor.intercept(makeContext({ statusCode: 204 }), next),
    );
    expect(result).toBeUndefined();
    expect(next.handle).toHaveBeenCalledTimes(1);
    expect(reflector.getAllAndOverride).not.toHaveBeenCalled();
  });

  it('does not treat partial paginated shapes as pagination', async () => {
    const { interceptor } = makeInterceptor('Message');
    const result = await run(interceptor, makeContext({}), {
      rows: [],
      total: 0,
      page: 1,
    });
    expect(result).toEqual({
      success: true,
      message: 'Message',
      data: { rows: [], total: 0, page: 1 },
    });
  });
});
