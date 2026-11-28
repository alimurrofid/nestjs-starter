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
import { DataTableQueryDto } from '../../common/dto/data-table-query.dto.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { CreateRoleDto, UpdateRoleDto } from './roles.dto.js';
import {
  RoleDetailSchema,
  RoleSchema,
  type RoleDetail,
  type RoleResponse,
} from './roles.mapper.js';
import { RolesService } from './roles.service.js';

@ApiTags('roles')
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermissions('settings.roles.view')
  @ResponseMessage('Data berhasil diambil.')
  @ApiEndpoint({
    summary: 'Daftar role',
    description: 'Daftar role terpaginasikan.',
    paginated: RoleSchema,
  })
  list(@Query() query: DataTableQueryDto) {
    return this.roles.list(query);
  }

  @Get(':id')
  @RequirePermissions('settings.roles.view')
  @ApiEndpoint({
    summary: 'Detail role',
    description: 'Detail role beserta permission.',
    response: RoleDetailSchema,
    errors: [404],
  })
  show(@Param('id', ParseIntPipe) id: number): Promise<RoleDetail> {
    return this.roles.findById(id);
  }

  @Post()
  @RequirePermissions('settings.roles.create')
  @ApiEndpoint({
    summary: 'Buat role baru',
    description: 'Role dibuat.',
    status: 201,
    response: RoleSchema,
    errors: [409],
  })
  create(
    @Body() dto: CreateRoleDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<RoleResponse> {
    return this.roles.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('settings.roles.update')
  @ApiEndpoint({
    summary: 'Perbarui role',
    description: 'Role diperbarui.',
    response: RoleSchema,
    errors: [404, 409],
  })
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
  @ApiEndpoint({
    summary: 'Hapus role',
    description: 'Role dihapus permanen.',
    status: 204,
    errors: [404, 409],
  })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.roles.remove(id, user);
  }

  @Post('bulk-delete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('settings.roles.delete')
  @ResponseMessage('Role berhasil dihapus.')
  @ApiEndpoint({
    summary: 'Hapus banyak role',
    description:
      'Role dihapus permanen; data.deleted berisi jumlah yang benar-benar dihapus.',
    response: BulkDeleteResultSchema,
    errors: [409],
  })
  bulkDelete(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.roles.bulkDelete(dto, user);
  }
}
