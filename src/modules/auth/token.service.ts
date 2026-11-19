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
        issuer: env.APP_NAME,
        audience: 'starter-frontend',
      });
      if (
        payload.typ !== 'access' ||
        payload.ver !== 1 ||
        typeof payload.sid !== 'string'
      ) {
        throw new Error('Invalid access token payload');
      }
      return payload;
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw new BusinessException({
          status: 401,
          code: 'TOKEN_EXPIRED',
          message: 'Access token kedaluwarsa.',
        });
      }
      throw new BusinessException({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Sesi tidak valid. Silakan login kembali.',
      });
    }
  }

  generateRefreshToken(): string {
    return randomBytes(32).toString('base64url');
  }

  hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
