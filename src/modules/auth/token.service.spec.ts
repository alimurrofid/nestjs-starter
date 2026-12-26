import { JwtService } from '@nestjs/jwt';
import { describe, expect, it, vi } from 'vitest';
import { BusinessException } from '../../common/errors/business.exception.js';
import { env } from '../../config/env.js';
import { TokenService, verifyRequestAccessToken } from './token.service.js';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const jwt = new JwtService();
const service = new TokenService(jwt);

function sign(
  overrides: Record<string, unknown>,
  expiresIn = 60,
): Promise<string> {
  return jwt.signAsync(
    {
      sub: '1',
      sid: SESSION_ID,
      typ: 'access',
      ver: 1,
      ...overrides,
    },
    {
      secret: env.JWT_ACCESS_SECRET,
      expiresIn,
      issuer: env.APP_NAME,
      audience: 'starter-frontend',
    },
  );
}

describe('TokenService', () => {
  it('accepts an access token with ver=1', async () => {
    const token = await sign({});
    await expect(service.verifyAccessToken(token)).resolves.toMatchObject({
      sub: '1',
      sid: SESSION_ID,
      typ: 'access',
      ver: 1,
    });
  });

  it('rejects an access token with an unsupported claims version', async () => {
    const token = await sign({ ver: 2 });
    await expect(service.verifyAccessToken(token)).rejects.toBeInstanceOf(
      BusinessException,
    );
    await expect(service.verifyAccessToken(token)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });

  it('rejects an expired access token with TOKEN_EXPIRED', async () => {
    const token = await sign({}, -10);
    await expect(service.verifyAccessToken(token)).rejects.toMatchObject({
      status: 401,
      code: 'TOKEN_EXPIRED',
    });
  });

  it('rejects non-numeric, zero, negative, or unsafe sub claims', async () => {
    for (const sub of ['abc', '0', '-1', '1.5', 123, '99999999999999999999']) {
      const token = await sign({ sub });
      await expect(service.verifyAccessToken(token)).rejects.toMatchObject({
        status: 401,
        code: 'UNAUTHENTICATED',
      });
    }
  });

  it('signs access tokens and hashes refresh tokens', async () => {
    const token = await service.signAccessToken(1, SESSION_ID);
    const claims = await service.verifyAccessToken(token);
    expect(claims).toMatchObject({
      sub: '1',
      sid: SESSION_ID,
      typ: 'access',
      ver: 1,
    });

    const first = service.generateRefreshToken();
    const second = service.generateRefreshToken();
    expect(first).not.toBe(second);
    expect(service.hashRefreshToken('abc')).toBe(
      service.hashRefreshToken('abc'),
    );
    expect(service.hashRefreshToken('abc')).not.toBe('abc');
  });

  it('rejects tokens with a wrong type or non-string sid', async () => {
    for (const overrides of [{ typ: 'refresh' }, { sid: 123 }]) {
      const token = await sign(overrides);
      await expect(service.verifyAccessToken(token)).rejects.toMatchObject({
        status: 401,
        code: 'UNAUTHENTICATED',
      });
    }
  });

  it('rejects tokens signed with a different secret', async () => {
    const token = await jwt.signAsync(
      { sub: '1', sid: SESSION_ID, typ: 'access', ver: 1 },
      {
        secret: 'another-secret-that-is-at-least-32-characters-long',
        expiresIn: 60,
        issuer: env.APP_NAME,
        audience: 'starter-frontend',
      },
    );
    await expect(service.verifyAccessToken(token)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });

  it('memoizes request token verification per request object and token value', async () => {
    const claims = {
      sub: '1',
      sid: SESSION_ID,
      typ: 'access' as const,
      ver: 1,
      iat: 1,
      exp: 2,
      iss: env.APP_NAME,
      aud: 'starter-frontend',
    };
    const verifyAccessToken = vi.fn().mockResolvedValue(claims);
    const request = {};

    const first = verifyRequestAccessToken(request, 'token-1', {
      verifyAccessToken,
    });
    const second = verifyRequestAccessToken(request, 'token-1', {
      verifyAccessToken,
    });
    expect(second).toBe(first);
    await expect(first).resolves.toEqual(claims);
    expect(verifyAccessToken).toHaveBeenCalledTimes(1);

    await verifyRequestAccessToken(request, 'token-2', { verifyAccessToken });
    expect(verifyAccessToken).toHaveBeenCalledTimes(2);
    expect(verifyAccessToken).toHaveBeenNthCalledWith(2, 'token-2');
  });

  it('memoizes rejected verification promises without unhandled rejections', async () => {
    const verifyAccessToken = vi
      .fn()
      .mockRejectedValueOnce(
        BusinessException.unauthenticated('Invalid session.'),
      );
    const request = {};

    const first = verifyRequestAccessToken(request, 'token-1', {
      verifyAccessToken,
    });
    await expect(first).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
    const second = verifyRequestAccessToken(request, 'token-1', {
      verifyAccessToken,
    });
    await expect(second).rejects.toMatchObject({ status: 401 });
    expect(verifyAccessToken).toHaveBeenCalledTimes(1);
  });
});
