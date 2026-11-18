import { Global, Module } from '@nestjs/common';
import { MenuService } from './menu.service.js';
import { PermissionService } from './permission.service.js';

@Global()
@Module({
  providers: [PermissionService, MenuService],
  exports: [PermissionService, MenuService],
})
export class RbacModule {}
