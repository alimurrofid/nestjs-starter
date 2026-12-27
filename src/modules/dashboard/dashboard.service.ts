import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { DatabaseService } from '../../database/database.service.js';

export const CountActiveSchema = z
  .object({
    total: z.number().int().meta({ example: 100 }),
    active: z.number().int().meta({ example: 90 }),
  })
  .meta({ id: 'CountActive' });

export const DashboardSummarySchema = z
  .object({
    products: CountActiveSchema,
    users: CountActiveSchema,
    roles: CountActiveSchema,
    permissions: CountActiveSchema,
    menus: CountActiveSchema,
  })
  .meta({ id: 'DashboardSummary' });

export type DashboardSummary = z.infer<typeof DashboardSummarySchema>;

@Injectable()
export class DashboardService {
  constructor(private readonly database: DatabaseService) {}

  async summary(): Promise<DashboardSummary> {
    const result = await this.database.db.execute<Record<string, number>>(sql`
      select
        (select count(*)::int from m_products) as products_total,
        (select count(*)::int from m_products where is_active) as products_active,
        (select count(*)::int from m_users) as users_total,
        (select count(*)::int from m_users where is_active) as users_active,
        (select count(*)::int from m_roles) as roles_total,
        (select count(*)::int from m_roles where is_active) as roles_active,
        (select count(*)::int from m_permissions) as permissions_total,
        (select count(*)::int from m_permissions where is_active) as permissions_active,
        (select count(*)::int from m_menus) as menus_total,
        (select count(*)::int from m_menus where is_active) as menus_active
    `);
    const row = result.rows[0] ?? {};
    const value = (key: string) => Number(row[key] ?? 0);
    return {
      products: {
        total: value('products_total'),
        active: value('products_active'),
      },
      users: { total: value('users_total'), active: value('users_active') },
      roles: { total: value('roles_total'), active: value('roles_active') },
      permissions: {
        total: value('permissions_total'),
        active: value('permissions_active'),
      },
      menus: { total: value('menus_total'), active: value('menus_active') },
    };
  }
}
