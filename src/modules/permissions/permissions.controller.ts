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
import {
  CreatePermissionDto,
  UpdatePermissionDto,
} from './permissions.dto.js';
import {
  PermissionSchema,
  type PermissionResponse,
} from './permissions.mapper.js';
import { PermissionsService } from './permissions.service.js';

@ApiTags('permissions')
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissions: PermissionsService) {}

  @Get()
  @RequirePermissions('settings.permissions.view')
  @ResponseMessage('Data berhasil diambil.')
  @ApiEndpoint({
    summary: 'Daftar permission',
    description: 'Daftar permission terpaginasikan.',
    paginated: PermissionSchema,
  })
  list(@Query() query: DataTableQueryDto) {
    return this.permissions.list(query);
  }

  @Post()
  @RequirePermissions('settings.permissions.create')
  @ApiEndpoint({
    summary: 'Buat permission baru',
    description: 'Permission dibuat.',
    status: 201,
    response: PermissionSchema,
    errors: [409],
  })
  create(
    @Body() dto: CreatePermissionDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PermissionResponse> {
    return this.permissions.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('settings.permissions.update')
  @ApiEndpoint({
    summary: 'Perbarui permission',
    description: 'Permission diperbarui.',
    response: PermissionSchema,
    errors: [404, 409],
  })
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
  @ApiEndpoint({
    summary: 'Hapus permission',
    description: 'Permission dihapus permanen.',
    status: 204,
    errors: [404, 409],
  })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.permissions.remove(id, user);
  }

  @Post('bulk-delete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('settings.permissions.delete')
  @ResponseMessage('Permission berhasil dihapus.')
  @ApiEndpoint({
    summary: 'Hapus banyak permission',
    description:
      'Permission dihapus permanen; data.deleted berisi jumlah yang benar-benar dihapus.',
    response: BulkDeleteResultSchema,
    errors: [409],
  })
  bulkDelete(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.permissions.bulkDelete(dto, user);
  }
}
