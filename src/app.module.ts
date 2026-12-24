import {
  Module,
  type NestModule,
  type MiddlewareConsumer,
  RequestMethod,
  type ExecutionContext,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import {
  DEFAULT_IPV6_SUBNET_PREFIX,
  normalizeIp,
  ThrottlerModule,
} from '@nestjs/throttler';
import { createObserveModule } from '@nestjs/observe';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard.js';
import { CsrfGuard } from './common/guards/csrf.guard.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { PermissionsGuard } from './common/guards/permissions.guard.js';
import { AuditContextInterceptor } from './common/interceptors/audit-context.interceptor.js';
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware.js';
import { env } from './config/env.js';
import { AccessModule } from './modules/access/access.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { MenusModule } from './modules/menus/menus.module.js';
import { PermissionsModule } from './modules/permissions/permissions.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { RbacModule } from './modules/rbac/rbac.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { DatabaseModule } from './database/database.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isMutation(context: ExecutionContext): boolean {
  const request = context.switchToHttp().getRequest<{ method?: string }>();
  return !READ_METHODS.has((request.method ?? 'GET').toUpperCase());
}

function isAuthHandler(context: ExecutionContext, handler: string): boolean {
  return (
    context.getClass().name === 'AuthController' &&
    context.getHandler().name === handler
  );
}

function ipTracker(req: Record<string, unknown>, prefix: string): string {
  const ip = typeof req.ip === 'string' ? req.ip : '';
  return `${prefix}:${normalizeIp(ip, DEFAULT_IPV6_SUBNET_PREFIX)}`;
}

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — enabled when OBSERVE_APP_KEY/SECRET are set.
    ObserveModule.forRoot({
      enabled: Boolean(env.OBSERVE_APP_KEY && env.OBSERVE_APP_SECRET),
      appKey: env.OBSERVE_APP_KEY ?? '',
      appSecret: env.OBSERVE_APP_SECRET ?? '',
      runtimeMetrics: !process.versions?.['webcontainer'],
      serviceId: env.APP_NAME,
    }),
    ThrottlerModule.forRoot({
      throttlers: [
        // Ordered before `default` (same 60s TTL, stable sort) so per-IP limits
        // run before username/cookie-family buckets and refresh DB lookups.
        {
          name: 'login_ip',
          ttl: 60_000,
          limit: 20,
          skipIf: (context) => !isAuthHandler(context, 'login'),
          getTracker: (req) => ipTracker(req, 'login-ip'),
        },
        {
          name: 'refresh_ip',
          ttl: 60_000,
          limit: 60,
          skipIf: (context) => !isAuthHandler(context, 'refresh'),
          getTracker: (req) => ipTracker(req, 'refresh-ip'),
        },
        {
          name: 'default',
          ttl: 60_000,
          limit: 120,
          skipIf: (context) => !isMutation(context),
        },
        {
          name: 'read',
          ttl: 60_000,
          limit: 300,
          skipIf: (context) => isMutation(context),
        },
      ],
    }),
    DatabaseModule,
    AuditModule,
    RbacModule,
    AuthModule,
    HealthModule,
    ProductsModule,
    UsersModule,
    RolesModule,
    PermissionsModule,
    AccessModule,
    MenusModule,
    DashboardModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: AuditContextInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(RequestIdMiddleware)
      .forRoutes({ path: '*', method: RequestMethod.ALL });
  }
}
