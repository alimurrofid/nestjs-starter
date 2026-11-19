import { SetMetadata } from '@nestjs/common';

export const OPTIONAL_AUTH_KEY = 'optionalAuth';

/**
 * Allows a route to run with an invalid or missing access token. Used only by
 * logout, which must stay idempotent and work when the access token has expired
 * while the refresh token is still valid (API-CONTRACT §7.4).
 */
export const OptionalAuth = (): MethodDecorator & ClassDecorator =>
  SetMetadata(OPTIONAL_AUTH_KEY, true);
