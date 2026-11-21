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
import { ApiCookieAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { Transform } from 'class-transformer';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';
import type { MenuNode } from '../rbac/menu.service.js';
import {
  BulkDeleteDto,
  CreateMenuDto,
  ReorderMenusDto,
  UpdateMenuDto,
} from './menus.dto.js';
import { MenusService } from './menus.service.js';

class MenuTreeQueryDto {
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (value === true || value === 'true' || value === '1') return true;
    if (value === false || value === 'false' || value === '0') return false;
    return value;
  })
  @IsBoolean()
  include_inactive?: boolean;
}

@ApiTags('menus')
@Controller('menus')
export class MenusController {
  constructor(private readonly menus: MenusService) {}

  @Get('tree')
  @RequirePermissions('settings.menus.view')
  @ApiCookieAuth('access_token')
  @ApiQuery({ name: 'include_inactive', required: false, type: Boolean })
  @ApiOperation({ operationId: 'menus.tree' })
  @ResponseMessage('Data berhasil diambil.')
  tree(@Query() query: MenuTreeQueryDto): Promise<MenuNode[]> {
    return this.menus.tree(query.include_inactive !== false);
  }

  @Post()
  @RequirePermissions('settings.menus.create')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'menus.create' })
  create(
    @Body() dto: CreateMenuDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<MenuNode> {
    return this.menus.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('settings.menus.update')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'menus.update' })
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
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'menus.delete' })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.menus.remove(id, user);
  }

  @Post('bulk-delete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('settings.menus.delete')
  @ApiCookieAuth('access_token')
  @ResponseMessage('Menu berhasil dihapus.')
  @ApiOperation({ operationId: 'menus.bulkDelete' })
  bulkDelete(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.menus.bulkDelete(dto, user);
  }

  @Put('reorder')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('settings.menus.update')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'menus.reorder' })
  async reorder(
    @Body() dto: ReorderMenusDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.menus.reorder(dto, user);
  }
}
