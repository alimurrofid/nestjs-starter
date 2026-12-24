import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { env, refreshTokenRememberSeconds } from '../../config/env.js';

const CSRF_COOKIE = 'csrf_token';
// Keep CSRF valid for the longest refresh-token lifetime. Otherwise a
// remember-me session can refresh after the CSRF cookie has already expired.
const CSRF_MAX_AGE_MS = refreshTokenRememberSeconds * 1000;

interface ParsedToken {
  expiresAt: number;
}

@Injectable()
export class CsrfService {
  private sign(random: string, expiresAt: number): string {
    const payload = `${random}.${expiresAt}`;
    const signature = createHmac('sha256', env.CSRF_SECRET)
      .update(payload)
      .digest('base64url');
    return `${payload}.${signature}`;
  }

  private parseToken(token: string | undefined): ParsedToken | null {
    if (!token) {
      return null;
    }
    const parts = token.split('.');
    if (parts.length !== 3) {
      return null;
    }
    const [random, expiresAtRaw, signature] = parts;
    if (!random || !expiresAtRaw || !signature) {
      return null;
    }

    const expiresAt = Number(expiresAtRaw);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
      return null;
    }

    const expected = createHmac('sha256', env.CSRF_SECRET)
      .update(`${random}.${expiresAtRaw}`)
      .digest('base64url');
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (
      actualBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(actualBuffer, expectedBuffer)
    ) {
      return null;
    }

    return { expiresAt };
  }

  createToken(): string {
    return this.sign(
      randomBytes(32).toString('base64url'),
      Date.now() + CSRF_MAX_AGE_MS,
    );
  }

  verifyToken(token: string | undefined): boolean {
    return this.parseToken(token) !== null;
  }

  rotate(response: Response): { token: string; expires_at: string } {
    const token = this.createToken();
    const expiresAt = Number(token.split('.')[1]);
    this.setCookie(response, token, CSRF_MAX_AGE_MS);
    return {
      token,
      expires_at: new Date(expiresAt).toISOString(),
    };
  }

  getOrCreate(
    request: Request,
    response: Response,
  ): { token: string; expires_at: string } {
    const existing = request.cookies?.[CSRF_COOKIE];
    const parsed = this.parseToken(existing);
    const now = Date.now();
    const token = parsed ? existing : this.createToken();
    const expiresAt = parsed?.expiresAt ?? now + CSRF_MAX_AGE_MS;
    this.setCookie(response, token, Math.max(0, expiresAt - now));
    return {
      token,
      expires_at: new Date(expiresAt).toISOString(),
    };
  }

  setCookie(response: Response, token: string, maxAge = CSRF_MAX_AGE_MS): void {
    response.cookie(CSRF_COOKIE, token, {
      httpOnly: false,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      path: '/',
      maxAge,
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
