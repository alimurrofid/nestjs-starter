import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ThrottlerStorageService,
  type ThrottlerModuleOptions,
} from '@nestjs/throttler';
import { describe, expect, it, vi } from 'vitest';
import { AppThrottlerGuard } from './app-throttler.guard.js';
import type { SessionService } from '../../modules/auth/session.service.js';
import type { TokenService } from '../../modules/auth/token.service.js';

const options: ThrottlerModuleOptions = {
  throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
};

class TestGuard extends AppThrottlerGuard {
  tracker(
    req: Record<string, unknown>,
    context: ExecutionContext,
  ): Promise<string> {
    return this.getTracker(req, context);
  }
}

function contextFor(handler: string): ExecutionContext {
  return {
    getHandler: () => ({ name: handler }),
    getClass: () => ({ name: 'AuthController' }),
  } as unknown as ExecutionContext;
}

function makeGuard(): {
  guard: TestGuard;
  tokens: { verifyAccessToken: ReturnType<typeof vi.fn> };
  sessions: { findFamilyIdByRefreshToken: ReturnType<typeof vi.fn> };
} {
  const tokens = { verifyAccessToken: vi.fn() };
  const sessions = { findFamilyIdByRefreshToken: vi.fn() };
  const guard = new TestGuard(
    options,
    new ThrottlerStorageService(),
    new Reflector(),
    tokens as unknown as TokenService,
    sessions as unknown as SessionService,
  );
  return { guard, tokens, sessions };
}

describe('AppThrottlerGuard', () => {
  it('normalizes the login tracker by IP and lowercase username', async () => {
    const { guard } = makeGuard();
    const tracker = await guard.tracker(
      { ip: '127.0.0.1', body: { username: '  SuPeR ' } },
      contextFor('login'),
    );
    expect(tracker).toBe('login:127.0.0.1:super');
  });

  it('uses the session family for refresh requests', async () => {
    const { guard, sessions } = makeGuard();
    sessions.findFamilyIdByRefreshToken.mockResolvedValue('family-1');
    const tracker = await guard.tracker(
      { ip: '127.0.0.1', cookies: { refresh_token: 'token' } },
      contextFor('refresh'),
    );
    expect(tracker).toBe('session:family-1');
  });

  it('uses the authenticated user id for general requests', async () => {
    const { guard, tokens } = makeGuard();
    tokens.verifyAccessToken.mockResolvedValue({ sub: '7' });
    const tracker = await guard.tracker(
      { ip: '127.0.0.1', cookies: { access_token: 'token' } },
      contextFor('list'),
    );
    expect(tracker).toBe('user:7');
  });

  it('falls back to IP when the access token is invalid', async () => {
    const { guard, tokens } = makeGuard();
    tokens.verifyAccessToken.mockRejectedValue(new Error('invalid'));
    const tracker = await guard.tracker(
      { ip: '127.0.0.1', cookies: { access_token: 'token' } },
      contextFor('list'),
    );
    expect(tracker).toBe('ip:127.0.0.1');
  });
});
