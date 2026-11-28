import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';
import { DataTableQueryDto } from '../../common/query/data-table.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { SetRolePermissionsDto, SetUserAccessDto } from './access.dto.js';
import {
  RolePermissionDetailSchema,
  RolePermissionSummarySchema,
  UserAccessSchema,
} from './access.mapper.js';
import { AccessService } from './access.service.js';

@ApiTags('access')
@Controller()
export class AccessController {
  constructor(private readonly access: AccessService) {}

  @Get('role-permissions')
  @RequirePermissions('settings.role-permissions.view')
  @ResponseMessage('Data berhasil diambil.')
  @ApiEndpoint({
    id: 'rolePermissions.list',
    summary: 'Daftar permission per role',
    description: 'Daftar role beserta permission ID tanpa pagination.',
    response: z.array(RolePermissionSummarySchema),
    schemaName: 'RolePermissionListEnvelope',
  })
  listRolePermissions() {
    return this.access.listRolePermissions();
  }

  @Put('role-permissions/:roleId')
  @RequirePermissions('settings.role-permissions.update')
  @ResponseMessage('Permission role diperbarui.')
  @ApiEndpoint({
    id: 'rolePermissions.update',
    summary: 'Perbarui permission role',
    description: 'Permission role diganti secara penuh.',
    response: RolePermissionDetailSchema,
    errors: [404, 409],
  })
  setRolePermissions(
    @Param('roleId', ParseIntPipe) roleId: number,
    @Body() dto: SetRolePermissionsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.access.setRolePermissions(roleId, dto, user);
  }

  @Get('user-access')
  @RequirePermissions('settings.user-access.view')
  @ResponseMessage('Data berhasil diambil.')
  @ApiEndpoint({
    id: 'userAccess.list',
    summary: 'Daftar akses user',
    description: 'Daftar user access terpaginasikan.',
    paginated: UserAccessSchema,
  })
  listUserAccess(@Query() query: DataTableQueryDto) {
    return this.access.listUserAccess(query);
  }

  @Put('user-access/:userId')
  @RequirePermissions('settings.user-access.update')
  @ResponseMessage('Akses user diperbarui.')
  @ApiEndpoint({
    id: 'userAccess.update',
    summary: 'Perbarui akses user',
    description: 'Role dan direct permission user diganti secara penuh.',
    response: UserAccessSchema,
    errors: [404, 409],
  })
  setUserAccess(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: SetUserAccessDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.access.setUserAccess(userId, dto, user);
  }
}
