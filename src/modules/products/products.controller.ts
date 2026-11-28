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
import { CreateProductDto, UpdateProductDto } from './products.dto.js';
import type { ProductResponse } from './products.mapper.js';
import { ProductsService } from './products.service.js';

@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @RequirePermissions('products.view')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'products.list' })
  @ResponseMessage('Data berhasil diambil.')
  list(@Query() query: DataTableQueryDto) {
    return this.products.list(query);
  }

  @Get(':id')
  @RequirePermissions('products.view')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'products.show' })
  show(@Param('id', ParseIntPipe) id: number): Promise<ProductResponse> {
    return this.products.findById(id);
  }

  @Post()
  @RequirePermissions('products.create')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'products.create' })
  create(
    @Body() dto: CreateProductDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProductResponse> {
    return this.products.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('products.update')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'products.update' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateProductDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProductResponse> {
    return this.products.update(id, dto, user);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('products.delete')
  @ApiCookieAuth('access_token')
  @ApiOperation({ operationId: 'products.delete' })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.products.remove(id, user);
  }

  @Post('bulk-delete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('products.delete')
  @ApiCookieAuth('access_token')
  @ResponseMessage('Produk berhasil dihapus.')
  @ApiOperation({ operationId: 'products.bulkDelete' })
  bulkDelete(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.products.bulkDelete(dto, user);
  }
}
