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
import { DataTableQueryDto } from '../../common/query/data-table.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { CreateProductDto, UpdateProductDto } from './products.dto.js';
import { ProductSchema, type ProductResponse } from './products.mapper.js';
import { ProductsService } from './products.service.js';

@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @RequirePermissions('products.view')
  @ResponseMessage('Fetched successfully.')
  @ApiEndpoint({
    summary: 'List products',
    description: 'Paginated list of products.',
    paginated: ProductSchema,
  })
  list(@Query() query: DataTableQueryDto) {
    return this.products.list(query);
  }

  @Get(':id')
  @RequirePermissions('products.view')
  @ApiEndpoint({
    summary: 'Get product detail',
    description: 'Product details.',
    response: ProductSchema,
    errors: [404],
  })
  show(@Param('id', ParseIntPipe) id: number): Promise<ProductResponse> {
    return this.products.findById(id);
  }

  @Post()
  @RequirePermissions('products.create')
  @ApiEndpoint({
    summary: 'Create product',
    description: 'Product created.',
    status: 201,
    response: ProductSchema,
    errors: [409],
  })
  create(
    @Body() dto: CreateProductDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProductResponse> {
    return this.products.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('products.update')
  @ApiEndpoint({
    summary: 'Update product',
    description: 'Product updated.',
    response: ProductSchema,
    errors: [404, 409],
  })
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
  @ApiEndpoint({
    summary: 'Delete product',
    description: 'Permanently deletes the product.',
    status: 204,
    errors: [404],
  })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.products.remove(id, user);
  }

  @Post('bulk-delete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('products.delete')
  @ResponseMessage('Products deleted successfully.')
  @ApiEndpoint({
    summary: 'Bulk delete products',
    description:
      'Permanently deletes products; data.deleted contains the number of rows deleted.',
    response: BulkDeleteResultSchema,
  })
  bulkDelete(
    @Body() dto: BulkDeleteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.products.bulkDelete(dto, user);
  }
}
