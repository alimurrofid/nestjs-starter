import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Put,
  Query,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';
import { DataTableQueryDto } from '../../common/query/data-table.js';
import { SetRolePermissionsDto, SetUserAccessDto } from './access.dto.js';
import { AccessService } from './access.service.js';

@ApiTags('access')
@Controller()
export class AccessController {
  constructor(private readonly access: AccessService) {}

  @Get('role-permissions')
  @RequirePermissions('settings.role-permissions.view')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'rolePermissions.list' })
  @ResponseMessage('Data berhasil diambil.')
  listRolePermissions() {
    return this.access.listRolePermissions();
  }

  @Put('role-permissions/:roleId')
  @RequirePermissions('settings.role-permissions.update')
  @ApiCookieAuth('access_token')
  @ResponseMessage('Permission role diperbarui.')
  @ApiOperation({ operationId: 'rolePermissions.update' })
  setRolePermissions(
    @Param('roleId', ParseIntPipe) roleId: number,
    @Body() dto: SetRolePermissionsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.access.setRolePermissions(roleId, dto, user);
  }

  @Get('user-access')
  @RequirePermissions('settings.user-access.view')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'userAccess.list' })
  @ResponseMessage('Data berhasil diambil.')
  listUserAccess(@Query() query: DataTableQueryDto) {
    return this.access.listUserAccess(query);
  }

  @Put('user-access/:userId')
  @RequirePermissions('settings.user-access.update')
  @ApiCookieAuth('access_token')
  @ResponseMessage('Akses user diperbarui.')
  @ApiOperation({ operationId: 'userAccess.update' })
  setUserAccess(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: SetUserAccessDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.access.setUserAccess(userId, dto, user);
  }
}
