import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { accessTokenSeconds, env } from '../../config/env.js';
import { BusinessException } from '../../common/errors/business.exception.js';

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  typ: 'access';
  ver: number;
  iat: number;
  exp: number;
  iss: string;
  aud: string;
}

const requestTokenCache = new WeakMap<
  object,
  { token: string; promise: Promise<AccessTokenClaims> }
>();

/**
 * Memoizes JWT verification on the current HTTP request object so
 * `AppThrottlerGuard` and `JwtAuthGuard` do not verify the same token twice.
 */
export function verifyRequestAccessToken(
  request: object,
  token: string,
  tokens: Pick<TokenService, 'verifyAccessToken'>,
): Promise<AccessTokenClaims> {
  const cached = requestTokenCache.get(request);
  if (cached && cached.token === token) {
    return cached.promise;
  }
  const promise = tokens.verifyAccessToken(token);
  // Prevent unhandled rejection if caller ignores/catches asynchronously.
  promise.catch(() => undefined);
  requestTokenCache.set(request, { token, promise });
  return promise;
}

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  async signAccessToken(userId: number, sessionId: string): Promise<string> {
    return this.jwt.signAsync(
      {
        sub: String(userId),
        sid: sessionId,
        typ: 'access',
        ver: 1,
      },
      {
        secret: env.JWT_ACCESS_SECRET,
        algorithm: 'HS256',
        expiresIn: accessTokenSeconds,
        issuer: env.APP_NAME,
        audience: 'starter-frontend',
      },
    );
  }

  async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    try {
      const payload = await this.jwt.verifyAsync<AccessTokenClaims>(token, {
        secret: env.JWT_ACCESS_SECRET,
        algorithms: ['HS256'],
        issuer: env.APP_NAME,
        audience: 'starter-frontend',
      });
      if (
        payload.typ !== 'access' ||
        payload.ver !== 1 ||
        typeof payload.sid !== 'string' ||
        typeof payload.sub !== 'string' ||
        !/^[1-9]\d*$/.test(payload.sub) ||
        !Number.isSafeInteger(Number(payload.sub))
      ) {
        throw new Error('Invalid access token payload');
      }
      return payload;
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw BusinessException.unauthenticated(
          'Access token has expired.',
          'TOKEN_EXPIRED',
        );
      }
      throw BusinessException.unauthenticated(
        'Invalid session. Please sign in again.',
      );
    }
  }

  generateRefreshToken(): string {
    return randomBytes(32).toString('base64url');
  }

  hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
