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

  @Get('role-permissions/list')
  @RequirePermissions('settings.role-permissions.view')
  @ResponseMessage('Fetched successfully.')
  @ApiEndpoint({
    id: 'rolePermissions.listPage',
    summary: 'List role permissions (paginated)',
    description:
      'Paginated list of roles with assigned permission summaries, with server-side search, filters, and sorting.',
    paginated: RolePermissionSummarySchema,
  })
  listRolePermissionsTable(@Query() query: DataTableQueryDto) {
    return this.access.listRolePermissionsTable(query);
  }

  @Get('role-permissions')
  @RequirePermissions('settings.role-permissions.view')
  @ResponseMessage('Fetched successfully.')
  @ApiEndpoint({
    id: 'rolePermissions.list',
    summary: 'List permissions per role',
    description: 'List of roles with their permission IDs without pagination.',
    response: z.array(RolePermissionSummarySchema),
    schemaName: 'RolePermissionListEnvelope',
  })
  listRolePermissions() {
    return this.access.listRolePermissions();
  }

  @Put('role-permissions/:roleId')
  @RequirePermissions('settings.role-permissions.update')
  @ResponseMessage('Role permissions updated.')
  @ApiEndpoint({
    id: 'rolePermissions.update',
    summary: 'Update role permissions',
    description:
      'Replaces all permissions assigned to the role. Unchanged inactive assignments are preserved; newly added permissions must be active.',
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
  @ResponseMessage('Fetched successfully.')
  @ApiEndpoint({
    id: 'userAccess.list',
    summary: 'List user access',
    description: 'Paginated list of user access assignments.',
    paginated: UserAccessSchema,
  })
  listUserAccess(@Query() query: DataTableQueryDto) {
    return this.access.listUserAccess(query);
  }

  @Put('user-access/:userId')
  @RequirePermissions('settings.user-access.update')
  @ResponseMessage('User access updated.')
  @ApiEndpoint({
    id: 'userAccess.update',
    summary: 'Update user access',
    description:
      'Replaces all roles and direct permissions assigned to the user. Unchanged inactive assignments are preserved; newly added roles and permissions must be active.',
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
