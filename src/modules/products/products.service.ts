import { Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service.js';
import { products, type ProductRow } from '../../database/schema/index.js';
import { isUniqueViolation } from '../../common/errors/pg-error.js';
import { BusinessException } from '../../common/errors/business.exception.js';
import {
  runDataTable,
  type DataTableConfig,
  type DataTableQueryDto,
} from '../../common/query/data-table.js';
import type { AuthenticatedUser } from '../../common/auth/auth-user.js';
import type { BulkDeleteDto } from '../../common/dto/bulk-delete.dto.js';
import { hasDefinedFields, trimNullable } from '../../common/utils/dto.js';
import { AuditService } from '../audit/audit.service.js';
import type { CreateProductDto, UpdateProductDto } from './products.dto.js';
import { toProductResponse, type ProductResponse } from './products.mapper.js';

const TABLE_CONFIG: DataTableConfig = {
  searchable: [products.code, products.name, products.brand, products.category],
  sortable: {
    code: products.code,
    name: products.name,
    brand: products.brand,
    category: products.category,
    unit: products.unit,
    price: products.price,
    stock: products.stock,
    is_active: products.isActive,
    created_at: products.createdAt,
    updated_at: products.updatedAt,
  },
  filterable: {
    code: products.code,
    name: products.name,
    brand: products.brand,
    category: products.category,
    unit: products.unit,
    price: products.price,
    stock: products.stock,
    is_active: products.isActive,
    created_at: products.createdAt,
    updated_at: products.updatedAt,
  },
  defaultSort: 'created_at',
  defaultDir: 'desc',
  tieBreaker: products.id,
};

@Injectable()
export class ProductsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(query: DataTableQueryDto) {
    const result = await runDataTable<ProductRow>({
      db: this.database.db,
      table: products,
      query,
      config: TABLE_CONFIG,
    });
    return {
      rows: result.rows.map(toProductResponse),
      total: result.total,
      page: result.page,
      perPage: result.perPage,
    };
  }

  async findById(id: number): Promise<ProductResponse> {
    const [row] = await this.database.db
      .select()
      .from(products)
      .where(eq(products.id, id))
      .limit(1);
    if (!row) throw BusinessException.notFound('Produk tidak ditemukan.');
    return toProductResponse(row);
  }

  async create(
    dto: CreateProductDto,
    user: AuthenticatedUser,
  ): Promise<ProductResponse> {
    try {
      const [row] = await this.database.db
        .insert(products)
        .values({
          code: dto.code,
          name: dto.name,
          brand: trimNullable(dto.brand) ?? null,
          category: trimNullable(dto.category) ?? null,
          unit: trimNullable(dto.unit) ?? null,
          description: trimNullable(dto.description) ?? null,
          price: String(dto.price),
          stock: dto.stock,
          isActive: dto.is_active ?? true,
          createdBy: user.id,
          updatedBy: user.id,
        })
        .returning();
      await this.audit.record({
        actorUserId: user.id,
        action: 'product.create',
        entityType: 'product',
        entityId: row.id,
        after: toProductResponse(row),
      });
      return toProductResponse(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw BusinessException.conflict(
          'Kode produk sudah digunakan.',
          'code',
        );
      }
      throw error;
    }
  }

  async update(
    id: number,
    dto: UpdateProductDto,
    user: AuthenticatedUser,
  ): Promise<ProductResponse> {
    const [current] = await this.database.db
      .select()
      .from(products)
      .where(eq(products.id, id))
      .limit(1);
    if (!current) throw BusinessException.notFound('Produk tidak ditemukan.');

    if (!hasDefinedFields(dto)) {
      throw BusinessException.validation(
        'body',
        'Minimal satu field harus diisi.',
      );
    }

    const updates: Partial<typeof products.$inferInsert> = {
      updatedBy: user.id,
    };
    if (dto.code !== undefined) updates.code = dto.code;
    if (dto.name !== undefined) updates.name = dto.name;
    if (dto.brand !== undefined) updates.brand = trimNullable(dto.brand) ?? null;
    if (dto.category !== undefined) {
      updates.category = trimNullable(dto.category) ?? null;
    }
    if (dto.unit !== undefined) updates.unit = trimNullable(dto.unit) ?? null;
    if (dto.description !== undefined) {
      updates.description = trimNullable(dto.description) ?? null;
    }
    if (dto.price !== undefined) updates.price = String(dto.price);
    if (dto.stock !== undefined) updates.stock = dto.stock;
    if (dto.is_active !== undefined) updates.isActive = dto.is_active;

    try {
      const [row] = await this.database.db
        .update(products)
        .set(updates)
        .where(eq(products.id, id))
        .returning();
      await this.audit.record({
        actorUserId: user.id,
        action: 'product.update',
        entityType: 'product',
        entityId: id,
        before: toProductResponse(current),
        after: toProductResponse(row),
      });
      return toProductResponse(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw BusinessException.conflict(
          'Kode produk sudah digunakan.',
          'code',
        );
      }
      throw error;
    }
  }

  async remove(id: number, user: AuthenticatedUser): Promise<void> {
    const [current] = await this.database.db
      .select()
      .from(products)
      .where(eq(products.id, id))
      .limit(1);
    if (!current) throw BusinessException.notFound('Produk tidak ditemukan.');
    await this.database.db.delete(products).where(eq(products.id, id));
    await this.audit.record({
      actorUserId: user.id,
      action: 'product.delete',
      entityType: 'product',
      entityId: id,
      before: toProductResponse(current),
    });
  }

  async bulkDelete(dto: BulkDeleteDto, user: AuthenticatedUser) {
    const deleted = await this.database.db
      .delete(products)
      .where(inArray(products.id, dto.ids))
      .returning({ id: products.id });
    if (deleted.length > 0) {
      await this.audit.record({
        actorUserId: user.id,
        action: 'product.bulk_delete',
        entityType: 'product',
        entityId: null,
        after: { ids: deleted.map((row) => row.id) },
      });
    }
    return { deleted: deleted.length };
  }
}
