import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, eq, isNull, gt, ne } from 'drizzle-orm';
import type { Request } from 'express';
import { DatabaseService, type Database } from '../../database/database.service.js';
import { userSessions, type UserSessionRow } from '../../database/schema/index.js';
import { BusinessException } from '../../common/errors/business.exception.js';
import { refreshTokenRememberSeconds, refreshTokenSeconds } from '../../config/env.js';
import { AuditService } from '../audit/audit.service.js';
import { TokenService } from './token.service.js';

export interface CreatedSession {
  sessionId: string;
  refreshToken: string;
  expiresAt: Date;
}

type Executor = Pick<Database, 'insert' | 'update' | 'select' | 'execute'>;

type RotationOutcome =
  | { kind: 'missing' }
  | { kind: 'reuse'; session: UserSessionRow }
  | { kind: 'expired' }
  | { kind: 'ok'; session: UserSessionRow; next: CreatedSession };

@Injectable()
export class SessionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  private async insertSession(
    executor: Executor,
    userId: number,
    remember: boolean,
    request?: Request,
    familyId?: string,
  ): Promise<CreatedSession> {
    const refreshToken = this.tokens.generateRefreshToken();
    const ttlSeconds = remember ? refreshTokenRememberSeconds : refreshTokenSeconds;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const [row] = await executor
      .insert(userSessions)
      .values({
        userId,
        familyId: familyId ?? randomUUID(),
        refreshTokenHash: this.tokens.hashRefreshToken(refreshToken),
        remember,
        userAgent: request?.get('user-agent') ?? null,
        ipAddress: request?.ip ?? null,
        expiresAt,
      })
      .returning({ id: userSessions.id });
    return { sessionId: row.id, refreshToken, expiresAt };
  }

  async createSession(
    userId: number,
    remember: boolean,
    request?: Request,
    familyId?: string,
  ): Promise<CreatedSession> {
    return this.insertSession(this.database.db, userId, remember, request, familyId);
  }

  async findByRefreshToken(refreshToken: string): Promise<UserSessionRow | undefined> {
    const [row] = await this.database.db
      .select()
      .from(userSessions)
      .where(eq(userSessions.refreshTokenHash, this.tokens.hashRefreshToken(refreshToken)))
      .limit(1);
    return row;
  }

  async findById(sessionId: string): Promise<UserSessionRow | undefined> {
    const [row] = await this.database.db
      .select()
      .from(userSessions)
      .where(eq(userSessions.id, sessionId))
      .limit(1);
    return row;
  }

  async findActiveById(sessionId: string): Promise<UserSessionRow | undefined> {
    const [row] = await this.database.db
      .select()
      .from(userSessions)
      .where(
        and(
          eq(userSessions.id, sessionId),
          isNull(userSessions.revokedAt),
          gt(userSessions.expiresAt, new Date()),
        ),
      )
      .limit(1);
    return row;
  }

  /**
   * Rotates a refresh token atomically. A row-level lock prevents two concurrent
   * refreshes from both succeeding. Reuse detection revokes the whole family
   * before throwing, so the revocation is committed.
   */
  async rotateSession(
    refreshToken: string,
    request?: Request,
  ): Promise<{ session: UserSessionRow; next: CreatedSession }> {
    const hash = this.tokens.hashRefreshToken(refreshToken);

    const outcome = await this.database.db.transaction(async (tx): Promise<RotationOutcome> => {
      const [session] = await tx
        .select()
        .from(userSessions)
        .where(eq(userSessions.refreshTokenHash, hash))
        .limit(1)
        .for('update');

      if (!session) return { kind: 'missing' };

      const now = new Date();
      if (session.revokedAt !== null || session.replacedBySessionId !== null) {
        await tx
          .update(userSessions)
          .set({ revokedAt: now })
          .where(and(eq(userSessions.familyId, session.familyId), isNull(userSessions.revokedAt)));
        return { kind: 'reuse', session };
      }
      if (session.expiresAt <= now) {
        return { kind: 'expired' };
      }

      const next = await this.insertSession(
        tx,
        session.userId,
        session.remember,
        request,
        session.familyId,
      );
      const [updated] = await tx
        .update(userSessions)
        .set({
          revokedAt: now,
          replacedBySessionId: next.sessionId,
          lastUsedAt: now,
        })
        .where(eq(userSessions.id, session.id))
        .returning();

      return { kind: 'ok', session: updated, next };
    });

    switch (outcome.kind) {
      case 'missing':
        throw new BusinessException({
          status: 401,
          code: 'UNAUTHENTICATED',
          message: 'Sesi tidak valid. Silakan login kembali.',
        });
      case 'reuse':
        await this.audit.record({
          actorUserId: outcome.session.userId,
          action: 'auth.refresh.reuse',
          entityType: 'user_session',
          entityId: outcome.session.id,
          request,
        });
        throw new BusinessException({
          status: 401,
          code: 'TOKEN_REVOKED',
          message: 'Sesi telah dicabut. Silakan login kembali.',
        });
      case 'expired':
        throw new BusinessException({
          status: 401,
          code: 'TOKEN_EXPIRED',
          message: 'Refresh token kedaluwarsa. Silakan login kembali.',
        });
      case 'ok':
        return { session: outcome.session, next: outcome.next };
    }
  }

  /**
   * Rotates the refresh token of the current session without changing the
   * session id, so the caller keeps its access token. Used by change-password.
   */
  async rotateCurrentSession(
    sessionId: string,
    request?: Request,
  ): Promise<{ refreshToken: string; remember: boolean }> {
    const [row] = await this.database.db
      .select()
      .from(userSessions)
      .where(eq(userSessions.id, sessionId))
      .limit(1);
    if (!row || row.revokedAt !== null) {
      throw new BusinessException({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Sesi tidak valid. Silakan login kembali.',
      });
    }

    const refreshToken = this.tokens.generateRefreshToken();
    const ttlSeconds = row.remember ? refreshTokenRememberSeconds : refreshTokenSeconds;
    await this.database.db
      .update(userSessions)
      .set({
        refreshTokenHash: this.tokens.hashRefreshToken(refreshToken),
        expiresAt: new Date(Date.now() + ttlSeconds * 1000),
        lastUsedAt: new Date(),
        userAgent: request?.get('user-agent') ?? row.userAgent,
        ipAddress: request?.ip ?? row.ipAddress,
      })
      .where(and(eq(userSessions.id, sessionId), isNull(userSessions.revokedAt)));

    return { refreshToken, remember: row.remember };
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.database.db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.id, sessionId), isNull(userSessions.revokedAt)));
  }

  async revokeAllForUser(userId: number, exceptSessionId?: string): Promise<void> {
    const conditions = [
      eq(userSessions.userId, userId),
      isNull(userSessions.revokedAt),
    ];
    if (exceptSessionId) {
      conditions.push(ne(userSessions.id, exceptSessionId));
    }
    await this.database.db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(...conditions));
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.database.db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.familyId, familyId), isNull(userSessions.revokedAt)));
  }

  async touchSession(sessionId: string): Promise<void> {
    await this.database.db
      .update(userSessions)
      .set({ lastUsedAt: new Date() })
      .where(eq(userSessions.id, sessionId));
  }
}
