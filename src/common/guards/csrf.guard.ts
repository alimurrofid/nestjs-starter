import { timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { BusinessException } from '../errors/business.exception.js';
import { CsrfService } from '../../modules/auth/csrf.service.js';
import { CSRF_TOKEN_COOKIE } from '../auth/cookies.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function safeEqual(a: string, b: string): boolean {
  const aBuffer = Buffer.from(a);
  const bBuffer = Buffer.from(b);
  return (
    aBuffer.length === bBuffer.length && timingSafeEqual(aBuffer, bBuffer)
  );
}

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly csrf: CsrfService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (!MUTATING_METHODS.has(request.method)) {
      return true;
    }

    const requestedWith = request.headers['x-requested-with'];
    const headerToken = request.headers['x-csrf-token'];
    const cookieToken = request.cookies?.[CSRF_TOKEN_COOKIE];

    const valid =
      requestedWith === 'XMLHttpRequest' &&
      typeof headerToken === 'string' &&
      typeof cookieToken === 'string' &&
      safeEqual(headerToken, cookieToken) &&
      this.csrf.verifyToken(cookieToken);

    if (!valid) {
      throw new BusinessException({
        status: 403,
        code: 'CSRF_INVALID',
        message: 'Token CSRF tidak valid atau tidak ada.',
      });
    }
    return true;
  }
}
