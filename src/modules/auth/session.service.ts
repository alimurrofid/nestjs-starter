import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNotNull, isNull, lt, ne, or } from 'drizzle-orm';
import type { Request } from 'express';
import {
  DatabaseService,
  type DbExecutor,
} from '../../database/database.service.js';
import {
  userSessions,
  users,
  type UserSessionRow,
} from '../../database/schema/index.js';
import { BusinessException } from '../../common/errors/business.exception.js';
import {
  refreshTokenRememberSeconds,
  refreshTokenSeconds,
} from '../../config/env.js';
import { AuditService } from '../audit/audit.service.js';
import { TokenService } from './token.service.js';

export interface CreatedSession {
  sessionId: string;
  refreshToken: string;
  expiresAt: Date;
}

type RotationOutcome =
  | { kind: 'missing' }
  | { kind: 'reuse'; session: UserSessionRow }
  | { kind: 'expired' }
  | { kind: 'inactive'; session: UserSessionRow }
  | { kind: 'ok'; session: UserSessionRow; next: CreatedSession };

@Injectable()
export class SessionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  private async insertSession(
    executor: DbExecutor,
    userId: number,
    remember: boolean,
    request?: Request,
    familyId?: string,
  ): Promise<CreatedSession> {
    const refreshToken = this.tokens.generateRefreshToken();
    const ttlSeconds = remember
      ? refreshTokenRememberSeconds
      : refreshTokenSeconds;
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
    return this.insertSession(
      this.database.db,
      userId,
      remember,
      request,
      familyId,
    );
  }

  async findByRefreshToken(
    refreshToken: string,
  ): Promise<UserSessionRow | undefined> {
    const [row] = await this.database.db
      .select()
      .from(userSessions)
      .where(
        eq(
          userSessions.refreshTokenHash,
          this.tokens.hashRefreshToken(refreshToken),
        ),
      )
      .limit(1);
    return row;
  }

  async findFamilyIdByRefreshToken(
    refreshToken: string,
  ): Promise<string | undefined> {
    const [row] = await this.database.db
      .select({ familyId: userSessions.familyId })
      .from(userSessions)
      .where(
        eq(
          userSessions.refreshTokenHash,
          this.tokens.hashRefreshToken(refreshToken),
        ),
      )
      .limit(1);
    return row?.familyId;
  }

  async findById(sessionId: string): Promise<UserSessionRow | undefined> {
    const [row] = await this.database.db
      .select()
      .from(userSessions)
      .where(eq(userSessions.id, sessionId))
      .limit(1);
    return row;
  }

  /**
   * Rotates a refresh token atomically. A row-level lock prevents two concurrent
   * refreshes from both succeeding. Reuse detection or inactive account revokes
   * the whole family inside the transaction before throwing.
   */
  async rotateSession(
    refreshToken: string,
    request?: Request,
  ): Promise<{ session: UserSessionRow; next: CreatedSession }> {
    const hash = this.tokens.hashRefreshToken(refreshToken);

    const outcome = await this.database.db.transaction(
      async (tx): Promise<RotationOutcome> => {
        const [session] = await tx
          .select()
          .from(userSessions)
          .where(eq(userSessions.refreshTokenHash, hash))
          .limit(1)
          .for('update');

        if (!session) return { kind: 'missing' };

        const now = new Date();
        if (
          session.revokedAt !== null ||
          session.replacedBySessionId !== null
        ) {
          await tx
            .update(userSessions)
            .set({ revokedAt: now })
            .where(
              and(
                eq(userSessions.familyId, session.familyId),
                isNull(userSessions.revokedAt),
              ),
            );
          return { kind: 'reuse', session };
        }
        if (session.expiresAt <= now) {
          return { kind: 'expired' };
        }

        const [user] = await tx
          .select({ isActive: users.isActive })
          .from(users)
          .where(eq(users.id, session.userId))
          .limit(1);
        if (!user || !user.isActive) {
          await tx
            .update(userSessions)
            .set({ revokedAt: now })
            .where(
              and(
                eq(userSessions.familyId, session.familyId),
                isNull(userSessions.revokedAt),
              ),
            );
          return { kind: 'inactive', session };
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
      },
    );

    switch (outcome.kind) {
      case 'missing':
        throw BusinessException.unauthenticated(
          'Invalid session. Please sign in again.',
        );
      case 'reuse':
        await this.audit.record({
          actorUserId: outcome.session.userId,
          action: 'auth.refresh.reuse',
          entityType: 'user_session',
          entityId: outcome.session.id,
          request,
        });
        throw BusinessException.unauthenticated(
          'Session has been revoked. Please sign in again.',
          'TOKEN_REVOKED',
        );
      case 'expired':
        throw BusinessException.unauthenticated(
          'Refresh token has expired. Please sign in again.',
          'TOKEN_EXPIRED',
        );
      case 'inactive':
        throw BusinessException.unauthenticated(
          'Session has been revoked. Please sign in again.',
          'TOKEN_REVOKED',
        );
      case 'ok':
        return { session: outcome.session, next: outcome.next };
    }
  }

  /**
   * Revokes every other session of the user and rotates the current session in
   * one transaction. The current row is revoked and replaced by a new row in
   * the same family, so a reused old refresh token is detected as reuse instead
   * of becoming a "missing" token. Used by change-password.
   */
  async revokeOtherSessionsAndRotateCurrent(
    executor: DbExecutor,
    userId: number,
    currentSessionId: string,
    request?: Request,
  ): Promise<CreatedSession & { remember: boolean }> {
    const [current] = await executor
      .select()
      .from(userSessions)
      .where(
        and(
          eq(userSessions.id, currentSessionId),
          eq(userSessions.userId, userId),
          isNull(userSessions.revokedAt),
        ),
      )
      .limit(1)
      .for('update');
    if (!current) {
      throw BusinessException.unauthenticated(
        'Invalid session. Please sign in again.',
      );
    }

    const now = new Date();
    await executor
      .update(userSessions)
      .set({ revokedAt: now })
      .where(
        and(
          eq(userSessions.userId, userId),
          isNull(userSessions.revokedAt),
          ne(userSessions.id, currentSessionId),
        ),
      );

    const next = await this.insertSession(
      executor,
      userId,
      current.remember,
      request,
      current.familyId,
    );
    await executor
      .update(userSessions)
      .set({
        revokedAt: now,
        replacedBySessionId: next.sessionId,
        lastUsedAt: now,
      })
      .where(eq(userSessions.id, currentSessionId));

    return { ...next, remember: current.remember };
  }

  /**
   * Revokes the whole token family for every session referenced by the logout
   * request. Row locks serialize this against a concurrent refresh rotation so
   * a freshly rotated session cannot survive logout.
   */
  async revokeSessionsForLogout(input: {
    sessionId?: string;
    refreshToken?: string;
  }): Promise<{ userId: number | null; sessionIds: string[] }> {
    return this.database.db.transaction(async (tx) => {
      const targets: { familyId: string; userId: number }[] = [];

      if (input.sessionId) {
        const [session] = await tx
          .select()
          .from(userSessions)
          .where(eq(userSessions.id, input.sessionId))
          .limit(1)
          .for('update');
        if (session) {
          targets.push({ familyId: session.familyId, userId: session.userId });
        }
      }

      if (input.refreshToken) {
        const hash = this.tokens.hashRefreshToken(input.refreshToken);
        const [session] = await tx
          .select()
          .from(userSessions)
          .where(eq(userSessions.refreshTokenHash, hash))
          .limit(1)
          .for('update');
        if (session) {
          targets.push({ familyId: session.familyId, userId: session.userId });
        }
      }

      if (targets.length === 0) {
        return { userId: null, sessionIds: [] };
      }

      const familyIds = [...new Set(targets.map((target) => target.familyId))];
      const revoked = await tx
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            inArray(userSessions.familyId, familyIds),
            isNull(userSessions.revokedAt),
          ),
        )
        .returning({ id: userSessions.id });

      return {
        userId: targets[0]?.userId ?? null,
        sessionIds: revoked.map((row) => row.id),
      };
    });
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.database.db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(eq(userSessions.id, sessionId), isNull(userSessions.revokedAt)),
      );
  }

  async revokeAllForUser(
    userId: number,
    exceptSessionId?: string,
    executor: DbExecutor = this.database.db,
  ): Promise<void> {
    const conditions = [
      eq(userSessions.userId, userId),
      isNull(userSessions.revokedAt),
    ];
    if (exceptSessionId) {
      conditions.push(ne(userSessions.id, exceptSessionId));
    }
    await executor
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(...conditions));
  }

  /**
   * Removes expired sessions and keeps recently revoked sessions for a short
   * audit window. Safe to run periodically on a single instance or cron.
   */
  async deleteExpiredSessions(
    now: Date = new Date(),
    revokedRetentionDays = 30,
  ): Promise<number> {
    const revokedCutoff = new Date(
      now.getTime() - revokedRetentionDays * 24 * 60 * 60 * 1000,
    );
    const deleted = await this.database.db
      .delete(userSessions)
      .where(
        or(
          lt(userSessions.expiresAt, now),
          and(
            isNotNull(userSessions.revokedAt),
            lt(userSessions.revokedAt, revokedCutoff),
          ),
        ),
      )
      .returning({ id: userSessions.id });
    return deleted.length;
  }
}
