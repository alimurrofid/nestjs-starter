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
  @ResponseMessage('Fetched successfully.')
  @ApiEndpoint({
    summary: 'Get menu tree',
    description: 'Ordered menu tree.',
    response: z.array(MenuNodeSchema),
    schemaName: 'MenuTreeEnvelope',
  })
  tree(@Query() query: MenuTreeQueryDto): Promise<MenuNode[]> {
    return this.menus.tree(query.include_inactive !== false);
  }

  @Post()
  @RequirePermissions('settings.menus.create')
  @ApiEndpoint({
    summary: 'Create menu',
    description: 'Menu created.',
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
    summary: 'Update menu',
    description: 'Menu updated.',
    response: MenuNodeSchema,
    errors: [404, 409],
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
    summary: 'Delete menu and subtree',
    description: 'Permanently deletes the menu and all its descendants.',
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
  @ResponseMessage('Menus deleted successfully.')
  @ApiEndpoint({
    summary: 'Bulk delete menus',
    description:
      'Permanently deletes menus and their subtrees; data.deleted contains the total number of deleted rows.',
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
    summary: 'Reorder menus',
    description: 'Updates sibling menu sort order.',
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
