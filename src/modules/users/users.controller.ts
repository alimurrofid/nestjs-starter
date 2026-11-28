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
import { DataTableQueryDto } from '../../common/query/data-table.js';
import type { UserDetail } from '../../common/mappers/user.mapper.js';
import { CreateUserDto, UpdateUserDto } from './users.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('settings.users.view')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'users.list' })
  @ResponseMessage('Data berhasil diambil.')
  list(@Query() query: DataTableQueryDto) {
    return this.users.list(query);
  }

  @Get(':id')
  @RequirePermissions('settings.users.view')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'users.show' })
  show(@Param('id', ParseIntPipe) id: number): Promise<UserDetail> {
    return this.users.findById(id);
  }

  @Post()
  @RequirePermissions('settings.users.create')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'users.create' })
  create(
    @Body() dto: CreateUserDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<UserDetail> {
    return this.users.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('settings.users.update')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'users.update' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<UserDetail> {
    return this.users.update(id, dto, user);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('settings.users.delete')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'users.delete' })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.users.remove(id, user);
  }

  @Post('bulk-delete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('settings.users.delete')
  @ApiCookieAuth('access_token')
  @ResponseMessage('User berhasil dihapus.')
  @ApiOperation({ operationId: 'users.bulkDelete' })
  bulkDelete(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.users.bulkDelete(dto, user);
  }
}
