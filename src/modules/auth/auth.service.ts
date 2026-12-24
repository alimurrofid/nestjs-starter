import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { DatabaseService } from '../../database/database.service.js';
import { users } from '../../database/schema/index.js';
import { BusinessException } from '../../common/errors/business.exception.js';
import {
  isUniqueViolation,
  pgErrorConstraint,
} from '../../common/errors/pg-error.js';
import { hasDefinedFields, trimNullable } from '../../common/utils/dto.js';
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  REFRESH_COOKIE_PATH,
  accessTokenCookieOptions,
  clearAuthCookieOptions,
  refreshTokenCookieOptions,
} from '../../common/auth/cookies.js';
import {
  accessTokenSeconds,
  refreshTokenRememberSeconds,
  refreshTokenSeconds,
} from '../../config/env.js';
import { AuditService } from '../audit/audit.service.js';
import { PermissionService } from '../rbac/permission.service.js';
import { MenuService } from '../rbac/menu.service.js';
import { CsrfService } from './csrf.service.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';
import { TokenService } from './token.service.js';
import type {
  ChangePasswordDto,
  LoginDto,
  UpdateProfileDto,
} from './auth.dto.js';
import {
  toAuthContext,
  toUserResponse,
  type AuthContext,
  type UserResponse,
} from './auth.mapper.js';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';

const LOCKOUT_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
    private readonly csrf: CsrfService,
    private readonly audit: AuditService,
    private readonly permissions: PermissionService,
    private readonly menus: MenuService,
  ) {}

  private setAuthCookies(
    request: Request,
    response: Response,
    accessToken: string,
    refreshToken: string,
    remember: boolean,
    rotateCsrf = false,
  ): void {
    response.cookie(
      ACCESS_TOKEN_COOKIE,
      accessToken,
      accessTokenCookieOptions(accessTokenSeconds * 1000),
    );
    const refreshTtl = remember
      ? refreshTokenRememberSeconds
      : refreshTokenSeconds;
    response.cookie(
      REFRESH_TOKEN_COOKIE,
      refreshToken,
      refreshTokenCookieOptions(refreshTtl * 1000),
    );
    if (rotateCsrf) {
      this.csrf.rotate(response);
    } else {
      this.csrf.getOrCreate(request, response);
    }
  }

  private clearAuthCookies(response: Response): void {
    response.clearCookie(ACCESS_TOKEN_COOKIE, clearAuthCookieOptions('/'));
    response.clearCookie(
      REFRESH_TOKEN_COOKIE,
      clearAuthCookieOptions(REFRESH_COOKIE_PATH),
    );
    this.csrf.clearCookie(response);
  }

  private async buildContext(userId: number): Promise<AuthContext> {
    const [user] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) {
      throw BusinessException.unauthenticated(
        'Invalid session. Please sign in again.',
      );
    }
    const effective = await this.permissions.getEffective(userId);
    const menuTree = await this.menus.treeForUser(userId, effective);
    return toAuthContext(user, effective.permissions, menuTree);
  }

  async login(
    dto: LoginDto,
    request: Request,
    response: Response,
  ): Promise<AuthContext> {
    const username = dto.username.trim().toLowerCase();
    const [user] = await this.database.db
      .select()
      .from(users)
      .where(sql`lower(${users.username}) = ${username}`)
      .limit(1);

    if (!user) {
      await this.passwords.verifyDummy(dto.password);
      const usernameDigest = createHash('sha256')
        .update(username)
        .digest('hex')
        .slice(0, 16);
      await this.audit.record({
        action: 'auth.login.failed',
        entityType: 'user',
        entityId: `unknown:${usernameDigest}`,
        request,
      });
      throw BusinessException.unauthenticated('Invalid username or password.');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.passwords.verifyDummy(dto.password);
      await this.audit.record({
        actorUserId: user.id,
        action: 'auth.login.locked',
        entityType: 'user',
        entityId: user.id,
        request,
      });
      throw BusinessException.unauthenticated('Invalid username or password.');
    }

    const passwordOk = await this.passwords.verify(
      user.passwordHash,
      dto.password,
    );
    if (!passwordOk) {
      const lockUntilIso = new Date(
        Date.now() + LOCKOUT_MINUTES * 60 * 1000,
      ).toISOString();
      await this.database.db
        .update(users)
        .set({
          failedLoginAttempts: sql`case when ${users.lockedUntil} > now() then ${users.failedLoginAttempts} when ${users.failedLoginAttempts} + 1 >= ${LOCKOUT_ATTEMPTS} then 0 else ${users.failedLoginAttempts} + 1 end`,
          lockedUntil: sql`case when ${users.lockedUntil} > now() then ${users.lockedUntil} when ${users.failedLoginAttempts} + 1 >= ${LOCKOUT_ATTEMPTS} then ${lockUntilIso}::timestamptz else null end`,
        })
        .where(eq(users.id, user.id));
      await this.audit.record({
        actorUserId: user.id,
        action: 'auth.login.failed',
        entityType: 'user',
        entityId: user.id,
        request,
      });
      throw BusinessException.unauthenticated('Invalid username or password.');
    }

    if (!user.isActive) {
      await this.audit.record({
        actorUserId: user.id,
        action: 'auth.login.inactive',
        entityType: 'user',
        entityId: user.id,
        request,
      });
      throw BusinessException.forbidden(
        'Account is inactive. Please contact an administrator.',
      );
    }

    await this.database.db
      .update(users)
      .set({
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      })
      .where(eq(users.id, user.id));

    const session = await this.sessions.createSession(
      user.id,
      dto.remember ?? false,
      request,
    );
    const accessToken = await this.tokens.signAccessToken(
      user.id,
      session.sessionId,
    );
    this.setAuthCookies(
      request,
      response,
      accessToken,
      session.refreshToken,
      dto.remember ?? false,
      true,
    );

    await this.audit.record({
      actorUserId: user.id,
      action: 'auth.login.success',
      entityType: 'user',
      entityId: user.id,
      request,
    });

    return this.buildContext(user.id);
  }

  async refresh(request: Request, response: Response): Promise<AuthContext> {
    const refreshToken = request.cookies?.[REFRESH_TOKEN_COOKIE];
    if (!refreshToken) {
      throw BusinessException.unauthenticated('Refresh token not found.');
    }

    let rotated: Awaited<ReturnType<SessionService['rotateSession']>>;
    try {
      rotated = await this.sessions.rotateSession(refreshToken, request);
    } catch (error) {
      if (
        error instanceof BusinessException &&
        (error.code === 'TOKEN_REVOKED' || error.code === 'TOKEN_EXPIRED')
      ) {
        this.clearAuthCookies(response);
      }
      throw error;
    }

    const { session, next } = rotated;
    const accessToken = await this.tokens.signAccessToken(
      session.userId,
      next.sessionId,
    );
    this.setAuthCookies(
      request,
      response,
      accessToken,
      next.refreshToken,
      session.remember,
    );

    await this.audit.record({
      actorUserId: session.userId,
      action: 'auth.refresh',
      entityType: 'user_session',
      entityId: next.sessionId,
      request,
    });

    return this.buildContext(session.userId);
  }

  async logout(
    user: AuthenticatedUser | undefined,
    request: Request,
    response: Response,
  ): Promise<void> {
    try {
      const refreshToken = request.cookies?.[REFRESH_TOKEN_COOKIE];
      const sessionsToRevoke = new Map<string, number>();
      if (user) {
        sessionsToRevoke.set(user.sessionId, user.id);
      }

      let refreshSessionUserId: number | undefined;
      if (refreshToken) {
        const session = await this.sessions.findByRefreshToken(refreshToken);
        if (session) {
          sessionsToRevoke.set(session.id, session.userId);
          refreshSessionUserId = session.userId;
        }
      }

      for (const sessionId of sessionsToRevoke.keys()) {
        await this.sessions.revokeSession(sessionId);
      }

      if (sessionsToRevoke.size > 0) {
        const sessionIds = [...sessionsToRevoke.keys()];
        await this.audit.record({
          actorUserId: user?.id ?? refreshSessionUserId ?? null,
          action: 'auth.logout',
          entityType: 'user_session',
          entityId: sessionIds[0] ?? null,
          after: { session_ids: sessionIds },
          request,
        });
      }
    } finally {
      // Always clear the browser cookies, even if a server-side revoke fails.
      this.clearAuthCookies(response);
    }
  }

  async logoutAll(
    user: AuthenticatedUser,
    request: Request,
    response: Response,
  ): Promise<void> {
    try {
      await this.sessions.revokeAllForUser(user.id);
      this.permissions.invalidate(user.id);
      await this.audit.record({
        actorUserId: user.id,
        action: 'auth.logout_all',
        entityType: 'user',
        entityId: user.id,
        request,
      });
    } finally {
      this.clearAuthCookies(response);
    }
  }

  async me(userId: number): Promise<AuthContext> {
    return this.buildContext(userId);
  }

  async updateProfile(
    user: AuthenticatedUser,
    dto: UpdateProfileDto,
    request: Request,
  ): Promise<UserResponse> {
    const [current] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);
    if (!current) {
      throw BusinessException.unauthenticated(
        'Invalid session. Please sign in again.',
      );
    }

    if (!hasDefinedFields(dto)) {
      throw BusinessException.validation(
        'body',
        'At least one field must be provided.',
      );
    }

    const updates: Partial<typeof users.$inferInsert> = {};
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};

    if (dto.name !== undefined && dto.name !== current.name) {
      updates.name = dto.name;
      before.name = current.name;
      after.name = dto.name;
    }
    if (dto.username !== undefined) {
      const username = dto.username.trim().toLowerCase();
      if (username !== current.username) {
        const [duplicate] = await this.database.db
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              sql`lower(${users.username}) = ${username}`,
              ne(users.id, user.id),
            ),
          )
          .limit(1);
        if (duplicate) {
          throw BusinessException.conflict(
            'Username is already in use.',
            'username',
          );
        }
        updates.username = username;
        before.username = current.username;
        after.username = username;
      }
    }
    if (dto.email !== undefined) {
      const email = dto.email?.trim().toLowerCase() || null;
      if (email !== current.email) {
        if (email !== null) {
          const [duplicate] = await this.database.db
            .select({ id: users.id })
            .from(users)
            .where(
              and(sql`lower(${users.email}) = ${email}`, ne(users.id, user.id)),
            )
            .limit(1);
          if (duplicate) {
            throw BusinessException.conflict(
              'Email is already in use.',
              'email',
            );
          }
        }
        updates.email = email;
        before.email = current.email;
        after.email = email;
      }
    }
    if (dto.phone !== undefined) {
      const phone = trimNullable(dto.phone) ?? null;
      if (phone !== current.phone) {
        updates.phone = phone;
        before.phone = current.phone;
        after.phone = phone;
      }
    }
    if (dto.address !== undefined) {
      const address = trimNullable(dto.address) ?? null;
      if (address !== current.address) {
        updates.address = address;
        before.address = current.address;
        after.address = address;
      }
    }

    if (Object.keys(updates).length === 0) {
      return toUserResponse(current);
    }

    updates.updatedBy = user.id;
    let updated: typeof users.$inferSelect | undefined;
    try {
      [updated] = await this.database.db
        .update(users)
        .set(updates)
        .where(eq(users.id, user.id))
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        const constraint = pgErrorConstraint(error)?.toLowerCase() ?? '';
        const field = constraint.includes('email') ? 'email' : 'username';
        const message =
          field === 'email'
            ? 'Email is already in use.'
            : 'Username is already in use.';
        throw BusinessException.conflict(message, field);
      }
      throw error;
    }
    if (!updated) {
      throw BusinessException.unauthenticated(
        'Invalid session. Please sign in again.',
      );
    }

    await this.audit.record({
      actorUserId: user.id,
      action: 'user.profile.update',
      entityType: 'user',
      entityId: user.id,
      before,
      after,
      request,
    });

    return toUserResponse(updated);
  }

  async changePassword(
    user: AuthenticatedUser,
    dto: ChangePasswordDto,
    request: Request,
    response: Response,
  ): Promise<void> {
    if (dto.password !== dto.password_confirmation) {
      throw BusinessException.validation(
        'password_confirmation',
        'Password confirmation does not match.',
      );
    }

    const [row] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);
    if (!row) {
      throw BusinessException.unauthenticated(
        'Invalid session. Please sign in again.',
      );
    }

    const ok = await this.passwords.verify(
      row.passwordHash,
      dto.current_password,
    );
    if (!ok) {
      throw BusinessException.validation(
        'current_password',
        'Current password is incorrect.',
      );
    }

    const passwordHash = await this.passwords.hash(dto.password);
    const now = new Date();
    const rotated = await this.database.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(users)
        .set({
          passwordHash,
          passwordChangedAt: now,
          updatedBy: user.id,
        })
        .where(and(eq(users.id, user.id), eq(users.isActive, true)))
        .returning({ id: users.id });
      if (!updated) {
        throw BusinessException.unauthenticated(
          'Invalid session. Please sign in again.',
        );
      }
      return this.sessions.revokeOtherSessionsAndRotateCurrent(
        tx,
        user.id,
        user.sessionId,
        request,
      );
    });

    const accessToken = await this.tokens.signAccessToken(
      user.id,
      rotated.sessionId,
    );
    this.setAuthCookies(
      request,
      response,
      accessToken,
      rotated.refreshToken,
      rotated.remember,
      true,
    );

    await this.audit.record({
      actorUserId: user.id,
      action: 'user.password.change',
      entityType: 'user',
      entityId: user.id,
      request,
    });
  }
}
