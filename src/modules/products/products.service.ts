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
import { AuditService } from '../audit/audit.service.js';
import type { BulkDeleteDto, CreateProductDto, UpdateProductDto } from './products.dto.js';
import { toProductResponse, type ProductResponse } from './products.mapper.js';

const TABLE_CONFIG: DataTableConfig = {
  searchable: [products.code, products.name, products.brand, products.category],
  sortable: {
    code: products.code,
    name: products.name,
    brand: products.brand,
    category: products.category,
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
  },
  defaultSort: 'created_at',
  defaultDir: 'desc',
  tieBreaker: products.id,
};

function notFound(): BusinessException {
  return new BusinessException({
    status: 404,
    code: 'NOT_FOUND',
    message: 'Produk tidak ditemukan.',
  });
}

function nullable(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return value.trim() === '' ? null : value;
}

function validation(field: string, message: string): BusinessException {
  return new BusinessException({
    status: 422,
    code: 'VALIDATION_ERROR',
    message: 'Validasi gagal.',
    errors: { [field]: [message] },
  });
}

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
    if (!row) throw notFound();
    return toProductResponse(row);
  }

  async create(dto: CreateProductDto, user: AuthenticatedUser): Promise<ProductResponse> {
    try {
      const [row] = await this.database.db
        .insert(products)
        .values({
          code: dto.code,
          name: dto.name,
          brand: nullable(dto.brand) ?? null,
          category: nullable(dto.category) ?? null,
          unit: nullable(dto.unit) ?? null,
          description: nullable(dto.description) ?? null,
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
        throw new BusinessException({
          status: 409,
          code: 'CONFLICT',
          message: 'Kode produk sudah digunakan.',
          errors: { code: ['Kode produk sudah digunakan.'] },
        });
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
    if (!current) throw notFound();

    const hasUpdate =
      dto.code !== undefined ||
      dto.name !== undefined ||
      dto.brand !== undefined ||
      dto.category !== undefined ||
      dto.unit !== undefined ||
      dto.description !== undefined ||
      dto.price !== undefined ||
      dto.stock !== undefined ||
      dto.is_active !== undefined;
    if (!hasUpdate) {
      throw validation('body', 'Minimal satu field harus diisi.');
    }

    const updates: Partial<typeof products.$inferInsert> = { updatedBy: user.id };
    if (dto.code !== undefined) updates.code = dto.code;
    if (dto.name !== undefined) updates.name = dto.name;
    if (dto.brand !== undefined) updates.brand = nullable(dto.brand) ?? null;
    if (dto.category !== undefined) updates.category = nullable(dto.category) ?? null;
    if (dto.unit !== undefined) updates.unit = nullable(dto.unit) ?? null;
    if (dto.description !== undefined) updates.description = nullable(dto.description) ?? null;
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
        throw new BusinessException({
          status: 409,
          code: 'CONFLICT',
          message: 'Kode produk sudah digunakan.',
          errors: { code: ['Kode produk sudah digunakan.'] },
        });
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
    if (!current) throw notFound();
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
