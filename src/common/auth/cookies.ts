import type { CookieOptions } from 'express';
import { env } from '../../config/env.js';

export const ACCESS_TOKEN_COOKIE = 'access_token';
export const REFRESH_TOKEN_COOKIE = 'refresh_token';
export const CSRF_TOKEN_COOKIE = 'csrf_token';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

function baseOptions(maxAge?: number): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/',
    ...(maxAge !== undefined ? { maxAge } : {}),
  };
}

export function accessTokenCookieOptions(maxAgeMs: number): CookieOptions {
  return baseOptions(maxAgeMs);
}

export function refreshTokenCookieOptions(maxAgeMs: number): CookieOptions {
  return { ...baseOptions(maxAgeMs), path: REFRESH_COOKIE_PATH };
}

export function clearAuthCookieOptions(path: string): CookieOptions {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path,
  };
}
