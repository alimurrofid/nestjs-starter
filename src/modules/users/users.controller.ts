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
import { ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';
import {
  BulkDeleteDto,
  BulkDeleteResultSchema,
} from '../../common/dto/bulk-delete.dto.js';
import {
  UserDetailSchema,
  UserSchema,
  type UserDetail,
} from '../../common/mappers/user.mapper.js';
import { DataTableQueryDto } from '../../common/query/data-table.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { CreateUserDto, UpdateUserDto } from './users.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('settings.users.view')
  @ResponseMessage('Fetched successfully.')
  @ApiEndpoint({
    summary: 'List users',
    description: 'Paginated list of users.',
    paginated: UserSchema,
  })
  list(@Query() query: DataTableQueryDto) {
    return this.users.list(query);
  }

  @Get(':id')
  @RequirePermissions('settings.users.view')
  @ApiEndpoint({
    summary: 'Get user detail',
    description: 'User details including roles and permissions.',
    response: UserDetailSchema,
    errors: [404],
  })
  show(@Param('id', ParseIntPipe) id: number): Promise<UserDetail> {
    return this.users.findById(id);
  }

  @Post()
  @RequirePermissions('settings.users.create')
  @ApiEndpoint({
    summary: 'Create user',
    description: 'User created.',
    status: 201,
    response: UserDetailSchema,
    errors: [409],
  })
  create(
    @Body() dto: CreateUserDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<UserDetail> {
    return this.users.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('settings.users.update')
  @ApiEndpoint({
    summary: 'Update user',
    description:
      'User updated. Unchanged inactive role assignments are preserved; newly added roles must be active.',
    response: UserDetailSchema,
    errors: [404, 409],
  })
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
  @ApiEndpoint({
    summary: 'Delete user',
    description:
      'Permanently deletes the user and revokes sessions and assignments.',
    status: 204,
    errors: [404, 409],
  })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.users.remove(id, user);
  }

  @Post('bulk-delete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('settings.users.delete')
  @ResponseMessage('Users deleted successfully.')
  @ApiEndpoint({
    summary: 'Bulk delete users',
    description:
      'Permanently deletes users; data.deleted contains the number of rows deleted.',
    response: BulkDeleteResultSchema,
    errors: [409],
  })
  bulkDelete(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.users.bulkDelete(dto, user);
  }
}
