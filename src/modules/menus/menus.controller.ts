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
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';
import {
  BulkDeleteDto,
  BulkDeleteResultSchema,
} from '../../common/dto/bulk-delete.dto.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import {
  CreateMenuDto,
  MenuTreeQueryDto,
  ReorderMenusDto,
  UpdateMenuDto,
} from './menus.dto.js';
import { MenuNodeSchema, type MenuNode } from './menus.mapper.js';
import { MenusService } from './menus.service.js';

@ApiTags('menus')
@Controller('menus')
export class MenusController {
  constructor(private readonly menus: MenusService) {}

  @Get('tree')
  @RequirePermissions('settings.menus.view')
  @ResponseMessage('Data berhasil diambil.')
  @ApiEndpoint({
    summary: 'Ambil tree menu',
    description: 'Tree menu terurut.',
    response: z.array(MenuNodeSchema),
    schemaName: 'MenuTreeEnvelope',
  })
  tree(@Query() query: MenuTreeQueryDto): Promise<MenuNode[]> {
    return this.menus.tree(query.include_inactive !== false);
  }

  @Post()
  @RequirePermissions('settings.menus.create')
  @ApiEndpoint({
    summary: 'Buat menu baru',
    description: 'Menu dibuat.',
    status: 201,
    response: MenuNodeSchema,
    errors: [409],
  })
  create(
    @Body() dto: CreateMenuDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<MenuNode> {
    return this.menus.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('settings.menus.update')
  @ApiEndpoint({
    summary: 'Perbarui menu',
    description: 'Menu diperbarui.',
    response: MenuNodeSchema,
    errors: [404],
  })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMenuDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<MenuNode> {
    return this.menus.update(id, dto, user);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('settings.menus.delete')
  @ApiEndpoint({
    summary: 'Hapus menu dan subtree',
    description: 'Menu dan seluruh descendant-nya dihapus permanen.',
    status: 204,
    errors: [404],
  })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.menus.remove(id, user);
  }

  @Post('bulk-delete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('settings.menus.delete')
  @ResponseMessage('Menu berhasil dihapus.')
  @ApiEndpoint({
    summary: 'Hapus banyak menu',
    description:
      'Menu dan subtree-nya dihapus permanen; data.deleted berisi jumlah baris yang terhapus.',
    response: BulkDeleteResultSchema,
  })
  bulkDelete(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.menus.bulkDelete(dto, user);
  }

  @Put('reorder')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('settings.menus.update')
  @ApiEndpoint({
    summary: 'Urutkan ulang menu',
    description: 'Urutan sibling diperbarui.',
    status: 204,
    errors: [404],
  })
  async reorder(
    @Body() dto: ReorderMenusDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.menus.reorder(dto, user);
  }
}
