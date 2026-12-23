import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RequestWithContext } from '../auth/auth-user.js';
import {
  ANY_PERMISSIONS_KEY,
  PERMISSIONS_KEY,
} from '../decorators/permissions.decorator.js';
import { BusinessException } from '../errors/business.exception.js';
import { PermissionService } from '../../modules/rbac/permission.service.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissions: PermissionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredAll = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    const requiredAny = this.reflector.getAllAndOverride<string[]>(
      ANY_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    const needsAll = requiredAll && requiredAll.length > 0;
    const needsAny = requiredAny && requiredAny.length > 0;
    if (!needsAll && !needsAny) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<RequestWithContext>();
    const user = request.user;
    if (!user) {
      throw new BusinessException({
        status: 401,
        code: 'UNAUTHENTICATED',
        message: 'Please sign in to continue.',
      });
    }

    const effective = await this.permissions.getEffective(user.id);
    if (effective.isSuperAdmin) {
      return true;
    }
    const set = new Set(effective.permissions);

    const allOk = !needsAll || requiredAll.every((code) => set.has(code));
    const anyOk = !needsAny || requiredAny.some((code) => set.has(code));

    if (!allOk || !anyOk) {
      throw new BusinessException({
        status: 403,
        code: 'FORBIDDEN',
        message: 'You do not have permission to perform this action.',
      });
    }
    return true;
  }
}
