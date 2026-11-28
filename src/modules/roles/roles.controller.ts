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
import { CreateRoleDto, UpdateRoleDto } from './roles.dto.js';
import type { RoleDetail, RoleResponse } from './roles.mapper.js';
import { RolesService } from './roles.service.js';

@ApiTags('roles')
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermissions('settings.roles.view')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'roles.list' })
  @ResponseMessage('Data berhasil diambil.')
  list(@Query() query: DataTableQueryDto) {
    return this.roles.list(query);
  }

  @Get(':id')
  @RequirePermissions('settings.roles.view')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'roles.show' })
  show(@Param('id', ParseIntPipe) id: number): Promise<RoleDetail> {
    return this.roles.findById(id);
  }

  @Post()
  @RequirePermissions('settings.roles.create')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'roles.create' })
  create(
    @Body() dto: CreateRoleDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<RoleResponse> {
    return this.roles.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('settings.roles.update')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'roles.update' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateRoleDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<RoleResponse> {
    return this.roles.update(id, dto, user);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('settings.roles.delete')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'roles.delete' })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.roles.remove(id, user);
  }

  @Post('bulk-delete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('settings.roles.delete')
  @ApiCookieAuth('access_token')
  @ResponseMessage('Role berhasil dihapus.')
  @ApiOperation({ operationId: 'roles.bulkDelete' })
  bulkDelete(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.roles.bulkDelete(dto, user);
  }
}
