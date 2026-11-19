import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { eq } from 'drizzle-orm';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { OPTIONAL_AUTH_KEY } from '../decorators/optional-auth.decorator.js';
import { ACCESS_TOKEN_COOKIE } from '../auth/cookies.js';
import type { AuthenticatedUser, RequestWithContext } from '../auth/auth-user.js';
import { BusinessException } from '../errors/business.exception.js';
import { DatabaseService } from '../../database/database.service.js';
import { users } from '../../database/schema/index.js';
import { SessionService } from '../../modules/auth/session.service.js';
import { TokenService } from '../../modules/auth/token.service.js';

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

    const optionalAuth = this.reflector.getAllAndOverride<boolean>(OPTIONAL_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context
      .switchToHttp()
      .getRequest<Request & RequestWithContext>();
    const token = request.cookies?.[ACCESS_TOKEN_COOKIE];
    if (!token) {
      if (optionalAuth) {
        return true;
      }
      throw new BusinessException({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Silakan login untuk melanjutkan.',
      });
    }

    try {
      const claims = await this.tokens.verifyAccessToken(token);

      const session = await this.sessions.findById(claims.sid);
      if (!session) {
        throw new BusinessException({
          status: 401,
          code: 'UNAUTHENTICATED',
          message: 'Sesi tidak valid. Silakan login kembali.',
        });
      }
      if (session.revokedAt !== null || session.replacedBySessionId !== null) {
        throw new BusinessException({
          status: 401,
          code: 'TOKEN_REVOKED',
          message: 'Sesi telah dicabut. Silakan login kembali.',
        });
      }
      if (session.expiresAt <= new Date()) {
        throw new BusinessException({
          status: 401,
          code: 'TOKEN_EXPIRED',
          message: 'Sesi telah kedaluwarsa. Silakan login kembali.',
        });
      }

      const [user] = await this.database.db
        .select({
          id: users.id,
          name: users.name,
          username: users.username,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, Number(claims.sub)))
        .limit(1);

      if (!user || !user.isActive) {
        await this.sessions.revokeSession(session.id);
        throw new BusinessException({
          status: 401,
          code: 'TOKEN_REVOKED',
          message: 'Sesi telah dicabut. Silakan login kembali.',
        });
      }

      const authUser: AuthenticatedUser = {
        id: user.id,
        sessionId: session.id,
        username: user.username,
        name: user.name,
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
