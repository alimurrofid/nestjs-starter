import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';
import { BulkDeleteDto } from '../../common/dto/bulk-delete.dto.js';
import { DataTableQueryDto } from '../../common/dto/data-table-query.dto.js';
import {
  CreatePermissionDto,
  UpdatePermissionDto,
} from './permissions.dto.js';
import type { PermissionResponse } from './permissions.mapper.js';
import { PermissionsService } from './permissions.service.js';

@ApiTags('permissions')
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissions: PermissionsService) {}

  @Get()
  @RequirePermissions('settings.permissions.view')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'permissions.list' })
  @ResponseMessage('Data berhasil diambil.')
  list(@Query() query: DataTableQueryDto) {
    return this.permissions.list(query);
  }

  @Post()
  @RequirePermissions('settings.permissions.create')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'permissions.create' })
  create(
    @Body() dto: CreatePermissionDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PermissionResponse> {
    return this.permissions.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('settings.permissions.update')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'permissions.update' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePermissionDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PermissionResponse> {
    return this.permissions.update(id, dto, user);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('settings.permissions.delete')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'permissions.delete' })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.permissions.remove(id, user);
  }

  @Post('bulk-delete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('settings.permissions.delete')
  @ApiCookieAuth('access_token')
  @ResponseMessage('Permission berhasil dihapus.')
  @ApiOperation({ operationId: 'permissions.bulkDelete' })
  bulkDelete(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.permissions.bulkDelete(dto, user);
  }
}
