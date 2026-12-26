import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Request } from 'express';
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { requestContext } from '../../common/request-context/request-context.js';
import { env } from '../../config/env.js';
import { AuditService } from './audit.service.js';

const originalEnv = {
  AUDIT_LOG_DIR: env.AUDIT_LOG_DIR,
  AUDIT_LOG_RETENTION_DAYS: env.AUDIT_LOG_RETENTION_DAYS,
  APP_TIME_ZONE: env.APP_TIME_ZONE,
};

interface LogEntryShape {
  timestamp: string;
  level: string;
  handler: string;
  action: string;
  actor_user_id: number | null;
  entity_type: string;
  entity_id: string | null;
  before: unknown;
  after: unknown;
  request_id: string | null;
  ip: string | null;
  user_agent: string | null;
}

function fakeRequest(
  input: {
    requestId?: string;
    auditHandler?: string;
    ip?: string;
    userAgent?: string;
  } = {},
): Request {
  return {
    requestId: input.requestId,
    auditHandler: input.auditHandler,
    ip: input.ip,
    get: vi.fn((name: string) =>
      name === 'user-agent' ? input.userAgent : undefined,
    ),
  } as unknown as Request;
}

async function readEntries(directory: string): Promise<LogEntryShape[]> {
  const files = (await readdir(directory))
    .filter((file) => file.startsWith('audit-') && file.endsWith('.log'))
    .sort();
  const contents = await Promise.all(
    files.map((file) => readFile(join(directory, file), 'utf8')),
  );
  return contents
    .flatMap((content) => content.split('\n'))
    .filter(Boolean)
    .map((line) => JSON.parse(line) as LogEntryShape);
}

describe('AuditService (filesystem)', () => {
  let directory: string;
  let service: AuditService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'nestjs-audit-'));
    env.AUDIT_LOG_DIR = directory;
    env.AUDIT_LOG_RETENTION_DAYS = 14;
    env.APP_TIME_ZONE = 'UTC';
  });

  afterEach(async () => {
    vi.useRealTimers();
    await rm(directory, { recursive: true, force: true });
  });

  afterAll(() => {
    env.AUDIT_LOG_DIR = originalEnv.AUDIT_LOG_DIR;
    env.AUDIT_LOG_RETENTION_DAYS = originalEnv.AUDIT_LOG_RETENTION_DAYS;
    env.APP_TIME_ZONE = originalEnv.APP_TIME_ZONE;
  });

  it('writes one pure JSONL entry per event with request and explicit context fields', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-15T10:20:30.000Z'));
    service = new AuditService();

    await service.record({
      actorUserId: 7,
      action: 'product.create',
      entityType: 'product',
      entityId: 42,
      before: { old: true },
      after: { id: 42 },
      handler: 'ProductsController@create',
      request: fakeRequest({
        requestId: 'req-1',
        ip: '127.0.0.1',
        userAgent: 'agent/1.0',
      }),
    });

    const content = await readFile(
      join(directory, 'audit-2026-03-15.log'),
      'utf8',
    );
    expect(content.endsWith('\n')).toBe(true);
    expect(content.trim().split('\n')).toHaveLength(1);
    expect(JSON.parse(content.trim())).toEqual({
      timestamp: '2026-03-15T10:20:30.000Z',
      level: 'info',
      handler: 'ProductsController@create',
      action: 'product.create',
      actor_user_id: 7,
      entity_type: 'product',
      entity_id: '42',
      before: { old: true },
      after: { id: 42 },
      request_id: 'req-1',
      ip: '127.0.0.1',
      user_agent: 'agent/1.0',
    });
  });

  it('uses the interceptor handler and request context from AsyncLocalStorage', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-15T11:00:00.000Z'));
    service = new AuditService();
    const req = fakeRequest({
      requestId: 'req-als',
      auditHandler: 'AuthController@login',
      ip: '10.0.0.5',
      userAgent: 'als-agent',
    });

    await requestContext.run(req, async () => {
      await service.record({
        action: 'auth.login.success',
        entityType: 'user',
        entityId: 7,
      });
    });
    await service.record({
      action: 'system.job',
      entityType: 'system',
      entityId: null,
    });

    const entries = await readEntries(directory);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      handler: 'AuthController@login',
      action: 'auth.login.success',
      actor_user_id: null,
      entity_id: '7',
      before: null,
      after: null,
      request_id: 'req-als',
      ip: '10.0.0.5',
      user_agent: 'als-agent',
    });
    expect(entries[1]).toMatchObject({
      handler: 'System@system.job',
      action: 'system.job',
      entity_id: null,
      before: null,
      after: null,
      request_id: null,
      ip: null,
      user_agent: null,
    });
  });

  it('redacts sensitive keys recursively, converts dates, and handles circular refs', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-15T12:00:00.000Z'));
    service = new AuditService();
    const circular: Record<string, unknown> = { safe: 'visible' };
    circular.self = circular;
    const before = {
      password: 'p',
      new_password: 'np',
      password_hash: 'ph',
      password_confirmation: 'pc',
      current_password: 'cp',
      refresh_token: 'rt',
      refresh_token_hash: 'rth',
      access_token: 'at',
      csrf_token: 'ct',
      cookie: 'c',
      cookies: { a: 'b' },
      secret: 's',
      token: 't',
      api_key: 'k',
      authorization: 'Bearer x',
      safe: 'ok',
      nested: {
        safeNumber: 3,
        inner: [{ token: 'array-secret', keep: true }],
        when: new Date('2026-01-01T00:00:00.000Z'),
      },
      circular,
    };

    await service.record({
      action: 'redaction.test',
      entityType: 'test',
      before,
      after: null,
    });

    const [entry] = await readEntries(directory);
    const beforeEntry = entry?.before as Record<string, unknown>;
    for (const key of [
      'password',
      'new_password',
      'password_hash',
      'password_confirmation',
      'current_password',
      'refresh_token',
      'refresh_token_hash',
      'access_token',
      'csrf_token',
      'cookie',
      'cookies',
      'secret',
      'token',
      'api_key',
      'authorization',
    ]) {
      expect(beforeEntry[key]).toBe('[REDACTED]');
    }
    expect(beforeEntry.safe).toBe('ok');
    expect(beforeEntry.nested).toEqual({
      safeNumber: 3,
      inner: [{ token: '[REDACTED]', keep: true }],
      when: '2026-01-01T00:00:00.000Z',
    });
    expect(beforeEntry.circular).toEqual({
      safe: 'visible',
      self: '[Circular]',
    });
    expect(entry?.after).toBeNull();
  });

  it('cleans up expired files only when the daily log file rolls over', async () => {
    env.AUDIT_LOG_RETENTION_DAYS = 10;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-20T12:00:00.000Z'));

    await writeFile(join(directory, 'audit-2026-03-09.log'), 'old\n');
    await writeFile(join(directory, 'audit-2026-03-10.log'), 'cutoff\n');
    await writeFile(join(directory, 'audit-2026-01-01.log'), 'very-old\n');
    await writeFile(join(directory, 'audit-2026-03-25.log'), 'future\n');
    await writeFile(join(directory, 'notes.txt'), 'keep\n');
    service = new AuditService();

    await service.record({ action: 'day.one', entityType: 'test' });

    let files = (await readdir(directory)).sort();
    expect(files).not.toContain('audit-2026-03-09.log');
    expect(files).not.toContain('audit-2026-01-01.log');
    expect(files).toContain('audit-2026-03-10.log');
    expect(files).toContain('audit-2026-03-25.log');
    expect(files).toContain('notes.txt');
    expect(files).toContain('audit-2026-03-20.log');

    // Same-day writes do not rescan or clean new stale files.
    await writeFile(join(directory, 'audit-2026-02-01.log'), 'late-stale\n');
    await service.record({ action: 'day.one.second', entityType: 'test' });
    files = (await readdir(directory)).sort();
    expect(files).toContain('audit-2026-02-01.log');

    // Advancing to the next day triggers cleanup based on the new cutoff.
    vi.setSystemTime(new Date('2026-03-21T01:00:00.000Z'));
    await service.record({ action: 'day.two', entityType: 'test' });
    files = (await readdir(directory)).sort();
    expect(files).not.toContain('audit-2026-02-01.log');
    expect(files).not.toContain('audit-2026-03-10.log');
    expect(files).toContain('audit-2026-03-20.log');
    expect(files).toContain('audit-2026-03-21.log');
  });

  it('serializes concurrent records in call order and flushes on shutdown', async () => {
    service = new AuditService();

    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        service.record({
          action: `queue.${index}`,
          entityType: 'queued',
          entityId: index,
        }),
      ),
    );
    await service.onApplicationShutdown();

    const entries = await readEntries(directory);
    expect(entries.map((entry) => entry.action)).toEqual(
      Array.from({ length: 10 }, (_, index) => `queue.${index}`),
    );
  });
});
