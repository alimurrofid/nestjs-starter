import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { eq } from 'drizzle-orm';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { OPTIONAL_AUTH_KEY } from '../decorators/optional-auth.decorator.js';
import { ACCESS_TOKEN_COOKIE } from '../auth/cookies.js';
import type {
  AuthenticatedUser,
  RequestWithContext,
} from '../auth/auth-user.js';
import { BusinessException } from '../errors/business.exception.js';
import { DatabaseService } from '../../database/database.service.js';
import { userSessions, users } from '../../database/schema/index.js';
import { SessionService } from '../../modules/auth/session.service.js';
import {
  TokenService,
  verifyRequestAccessToken,
} from '../../modules/auth/token.service.js';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
    private readonly database: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const optionalAuth = this.reflector.getAllAndOverride<boolean>(
      OPTIONAL_AUTH_KEY,
      [context.getHandler(), context.getClass()],
    );

    const request = context
      .switchToHttp()
      .getRequest<Request & RequestWithContext>();
    const token = request.cookies?.[ACCESS_TOKEN_COOKIE];
    if (!token) {
      if (optionalAuth) {
        return true;
      }
      throw BusinessException.unauthenticated('Please sign in to continue.');
    }

    try {
      const claims = await verifyRequestAccessToken(
        request,
        token,
        this.tokens,
      );

      const [row] = await this.database.db
        .select({
          sessionId: userSessions.id,
          revokedAt: userSessions.revokedAt,
          replacedBySessionId: userSessions.replacedBySessionId,
          expiresAt: userSessions.expiresAt,
          userId: users.id,
          userName: users.name,
          username: users.username,
          userIsActive: users.isActive,
        })
        .from(userSessions)
        .innerJoin(users, eq(users.id, userSessions.userId))
        .where(eq(userSessions.id, claims.sid))
        .limit(1);

      if (!row || row.userId !== Number(claims.sub)) {
        throw BusinessException.unauthenticated(
          'Invalid session. Please sign in again.',
        );
      }
      if (row.revokedAt !== null || row.replacedBySessionId !== null) {
        throw BusinessException.unauthenticated(
          'Session has been revoked. Please sign in again.',
          'TOKEN_REVOKED',
        );
      }
      if (row.expiresAt <= new Date()) {
        throw BusinessException.unauthenticated(
          'Session has expired. Please sign in again.',
          'TOKEN_EXPIRED',
        );
      }
      if (!row.userIsActive) {
        await this.sessions.revokeSession(row.sessionId);
        throw BusinessException.unauthenticated(
          'Session has been revoked. Please sign in again.',
          'TOKEN_REVOKED',
        );
      }

      const authUser: AuthenticatedUser = {
        id: row.userId,
        sessionId: row.sessionId,
        username: row.username,
        name: row.userName,
      };
      request.user = authUser;
      return true;
    } catch (error) {
      if (optionalAuth && error instanceof BusinessException) {
        return true;
      }
      throw error;
    }
  }
}
