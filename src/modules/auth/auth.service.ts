import { Injectable } from '@nestjs/common';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { DatabaseService } from '../../database/database.service.js';
import { users } from '../../database/schema/index.js';
import { BusinessException } from '../../common/errors/business.exception.js';
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  REFRESH_COOKIE_PATH,
  accessTokenCookieOptions,
  clearAuthCookieOptions,
  refreshTokenCookieOptions,
} from '../../common/auth/cookies.js';
import { accessTokenSeconds, refreshTokenRememberSeconds, refreshTokenSeconds } from '../../config/env.js';
import { AuditService } from '../audit/audit.service.js';
import { PermissionService } from '../rbac/permission.service.js';
import { MenuService } from '../rbac/menu.service.js';
import { CsrfService } from './csrf.service.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';
import { TokenService } from './token.service.js';
import type { ChangePasswordDto, LoginDto, UpdateProfileDto } from './auth.dto.js';
import { toAuthContext, toUserResponse, type AuthContext, type UserResponse } from './auth.mapper.js';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';

const LOCKOUT_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

function validationError(field: string, message: string): BusinessException {
  return new BusinessException({
    status: 422,
    code: 'VALIDATION_ERROR',
    message: 'Validasi gagal.',
    errors: { [field]: [message] },
  });
}

function conflictError(field: string, message: string): BusinessException {
  return new BusinessException({
    status: 409,
    code: 'CONFLICT',
    message,
    errors: { [field]: [message] },
  });
}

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
  ): void {
    response.cookie(
      ACCESS_TOKEN_COOKIE,
      accessToken,
      accessTokenCookieOptions(accessTokenSeconds * 1000),
    );
    const refreshTtl = remember ? refreshTokenRememberSeconds : refreshTokenSeconds;
    response.cookie(
      REFRESH_TOKEN_COOKIE,
      refreshToken,
      refreshTokenCookieOptions(refreshTtl * 1000),
    );
    this.csrf.getOrCreate(request, response);
  }

  private clearAuthCookies(response: Response): void {
    response.clearCookie(ACCESS_TOKEN_COOKIE, clearAuthCookieOptions('/'));
    response.clearCookie(REFRESH_TOKEN_COOKIE, clearAuthCookieOptions(REFRESH_COOKIE_PATH));
    this.csrf.clearCookie(response);
  }

  private async buildContext(userId: number): Promise<AuthContext> {
    const [user] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) {
      throw new BusinessException({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Sesi tidak valid. Silakan login kembali.',
      });
    }
    const [permissionList, menuTree] = await Promise.all([
      this.permissions.getEffectivePermissions(userId),
      this.menus.treeForUser(userId),
    ]);
    return toAuthContext(user, permissionList, menuTree);
  }

  async login(dto: LoginDto, request: Request, response: Response): Promise<AuthContext> {
    const username = dto.username.trim().toLowerCase();
    const [user] = await this.database.db
      .select()
      .from(users)
      .where(sql`lower(${users.username}) = ${username}`)
      .limit(1);

    if (!user) {
      await this.passwords.verifyDummy(dto.password);
      await this.audit.record({
        action: 'auth.login.failed',
        entityType: 'user',
        entityId: username,
        request,
      });
      throw new BusinessException({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Username atau password salah.',
      });
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.audit.record({
        actorUserId: user.id,
        action: 'auth.login.locked',
        entityType: 'user',
        entityId: user.id,
        request,
      });
      throw new BusinessException({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Username atau password salah.',
      });
    }

    const passwordOk = await this.passwords.verify(user.passwordHash, dto.password);
    if (!passwordOk) {
      const attempts = user.failedLoginAttempts + 1;
      const lockedUntil =
        attempts >= LOCKOUT_ATTEMPTS
          ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000)
          : null;
      await this.database.db
        .update(users)
        .set({
          failedLoginAttempts: attempts >= LOCKOUT_ATTEMPTS ? 0 : attempts,
          lockedUntil,
        })
        .where(eq(users.id, user.id));
      await this.audit.record({
        actorUserId: user.id,
        action: 'auth.login.failed',
        entityType: 'user',
        entityId: user.id,
        request,
      });
      throw new BusinessException({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Username atau password salah.',
      });
    }

    if (!user.isActive) {
      await this.audit.record({
        actorUserId: user.id,
        action: 'auth.login.inactive',
        entityType: 'user',
        entityId: user.id,
        request,
      });
      throw new BusinessException({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Akun tidak aktif. Hubungi administrator.',
      });
    }

    await this.database.db
      .update(users)
      .set({
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      })
      .where(eq(users.id, user.id));

    const session = await this.sessions.createSession(user.id, dto.remember ?? false, request);
    const accessToken = await this.tokens.signAccessToken(user.id, session.sessionId);
    this.setAuthCookies(request, response, accessToken, session.refreshToken, dto.remember ?? false);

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
      throw new BusinessException({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Refresh token tidak ditemukan.',
      });
    }

    const { session, next } = await this.sessions.rotateSession(refreshToken, request);

    const [user] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (!user || !user.isActive) {
      await this.sessions.revokeFamily(session.familyId);
      this.clearAuthCookies(response);
      throw new BusinessException({
        status: 401,
        code: 'TOKEN_REVOKED',
        message: 'Sesi telah dicabut. Silakan login kembali.',
      });
    }

    const accessToken = await this.tokens.signAccessToken(user.id, next.sessionId);
    this.setAuthCookies(request, response, accessToken, next.refreshToken, session.remember);

    await this.audit.record({
      actorUserId: user.id,
      action: 'auth.refresh',
      entityType: 'user_session',
      entityId: next.sessionId,
      request,
    });

    return this.buildContext(user.id);
  }

  async logout(request: Request, response: Response): Promise<void> {
    const refreshToken = request.cookies?.[REFRESH_TOKEN_COOKIE];
    if (refreshToken) {
      const session = await this.sessions.findByRefreshToken(refreshToken);
      if (session) {
        await this.sessions.revokeSession(session.id);
        await this.audit.record({
          actorUserId: session.userId,
          action: 'auth.logout',
          entityType: 'user_session',
          entityId: session.id,
          request,
        });
      }
    }
    this.clearAuthCookies(response);
  }

  async logoutAll(user: AuthenticatedUser, request: Request, response: Response): Promise<void> {
    await this.sessions.revokeAllForUser(user.id);
    this.permissions.invalidate(user.id);
    await this.audit.record({
      actorUserId: user.id,
      action: 'auth.logout_all',
      entityType: 'user',
      entityId: user.id,
      request,
    });
    this.clearAuthCookies(response);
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
      throw new BusinessException({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Sesi tidak valid. Silakan login kembali.',
      });
    }

    const hasField =
      dto.name !== undefined ||
      dto.username !== undefined ||
      dto.email !== undefined ||
      dto.phone !== undefined ||
      dto.address !== undefined;
    if (!hasField) {
      throw validationError('body', 'Minimal satu field harus diisi.');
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
          .where(and(sql`lower(${users.username}) = ${username}`, ne(users.id, user.id)))
          .limit(1);
        if (duplicate) {
          throw conflictError('username', 'Username sudah digunakan.');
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
              and(
                sql`lower(${users.email}) = ${email}`,
                ne(users.id, user.id),
              ),
            )
            .limit(1);
          if (duplicate) {
            throw conflictError('email', 'Email sudah digunakan.');
          }
        }
        updates.email = email;
        before.email = current.email;
        after.email = email;
      }
    }
    if (dto.phone !== undefined && dto.phone !== current.phone) {
      updates.phone = dto.phone || null;
      before.phone = current.phone;
      after.phone = updates.phone;
    }
    if (dto.address !== undefined && dto.address !== current.address) {
      updates.address = dto.address || null;
      before.address = current.address;
      after.address = updates.address;
    }

    if (Object.keys(updates).length === 0) {
      return toUserResponse(current);
    }

    updates.updatedBy = user.id;
    const [updated] = await this.database.db
      .update(users)
      .set(updates)
      .where(eq(users.id, user.id))
      .returning();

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
      throw validationError('password_confirmation', 'Konfirmasi password tidak cocok.');
    }

    const [row] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);
    if (!row) {
      throw new BusinessException({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Sesi tidak valid. Silakan login kembali.',
      });
    }

    const ok = await this.passwords.verify(row.passwordHash, dto.current_password);
    if (!ok) {
      throw validationError('current_password', 'Password saat ini salah.');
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
        .where(eq(users.id, user.id))
        .returning({ id: users.id });
      if (!updated) {
        throw new BusinessException({
          status: 401,
          code: 'UNAUTHENTICATED',
          message: 'Sesi tidak valid. Silakan login kembali.',
        });
      }
      return this.sessions.revokeOtherSessionsAndRotateCurrent(
        tx,
        user.id,
        user.sessionId,
        request,
      );
    });

    const accessToken = await this.tokens.signAccessToken(user.id, rotated.sessionId);
    this.setAuthCookies(
      request,
      response,
      accessToken,
      rotated.refreshToken,
      rotated.remember,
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
