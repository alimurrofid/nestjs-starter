import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { env } from '../../config/env.js';

const CSRF_COOKIE = 'csrf_token';
const CSRF_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class CsrfService {
  createToken(): string {
    const random = randomBytes(32).toString('base64url');
    const signature = createHmac('sha256', env.CSRF_SECRET)
      .update(random)
      .digest('base64url');
    return `${random}.${signature}`;
  }

  verifyToken(token: string | undefined): boolean {
    if (!token) {
      return false;
    }
    const [random, signature] = token.split('.');
    if (!random || !signature) {
      return false;
    }
    const expected = createHmac('sha256', env.CSRF_SECRET)
      .update(random)
      .digest('base64url');
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    return (
      actualBuffer.length === expectedBuffer.length &&
      timingSafeEqual(actualBuffer, expectedBuffer)
    );
  }

  getOrCreate(request: Request, response: Response): { token: string; expires_at: string } {
    const existing = request.cookies?.[CSRF_COOKIE];
    const token = this.verifyToken(existing) ? existing : this.createToken();
    this.setCookie(response, token);
    return {
      token,
      expires_at: new Date(Date.now() + CSRF_MAX_AGE_MS).toISOString(),
    };
  }

  setCookie(response: Response, token: string): void {
    response.cookie(CSRF_COOKIE, token, {
      httpOnly: false,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      path: '/',
      maxAge: CSRF_MAX_AGE_MS,
    });
  }

  clearCookie(response: Response): void {
    response.clearCookie(CSRF_COOKIE, {
      httpOnly: false,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      path: '/',
    });
  }
}
