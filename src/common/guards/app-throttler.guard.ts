import { Injectable, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '../auth/cookies.js';
import { SessionService } from '../../modules/auth/session.service.js';
import {
  TokenService,
  verifyRequestAccessToken,
} from '../../modules/auth/token.service.js';

const MAX_TRACKED_USERNAME_LENGTH = 64;
const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

interface TrackedRequest {
  ip?: string;
  body?: { username?: unknown };
  cookies?: Record<string, string | undefined>;
}

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
  ) {
    super(options, storageService, reflector);
  }

  /**
   * Rate limiting requires login per normalized IP + username, refresh per
   * session family, and general traffic per user (with IP fallback). The
   * throttler runs before JWT auth, so we resolve identity from cookies here
   * without changing the mandated guard order.
   */
  protected async getTracker(
    req: TrackedRequest,
    context?: ExecutionContext,
  ): Promise<string> {
    const handler = context?.getHandler()?.name;
    const controller = context?.getClass()?.name;

    if (controller === 'AuthController' && handler === 'login') {
      const rawUsername = req.body?.username;
      const username =
        typeof rawUsername === 'string'
          ? rawUsername
              .trimStart()
              .slice(0, MAX_TRACKED_USERNAME_LENGTH)
              .trimEnd()
              .toLowerCase()
          : '';
      return `login:${await super.getTracker(req)}:${username}`;
    }

    if (controller === 'AuthController' && handler === 'refresh') {
      const refreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE];
      if (refreshToken && REFRESH_TOKEN_PATTERN.test(refreshToken)) {
        const familyId =
          await this.sessions.findFamilyIdByRefreshToken(refreshToken);
        if (familyId) {
          return `session:${familyId}`;
        }
      }
      return `refresh-ip:${await super.getTracker(req)}`;
    }

    const accessToken = req.cookies?.[ACCESS_TOKEN_COOKIE];
    if (accessToken) {
      try {
        const claims = await verifyRequestAccessToken(
          req,
          accessToken,
          this.tokens,
        );
        return `user:${claims.sub}`;
      } catch {
        // Fall through to IP for invalid/expired tokens; JWT auth will reject
        // them unless the route explicitly allows optional authentication.
      }
    }

    return `ip:${await super.getTracker(req)}`;
  }
}
