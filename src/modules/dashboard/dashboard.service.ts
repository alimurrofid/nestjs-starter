import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service.js';

@Injectable()
export class DashboardService {
  constructor(private readonly database: DatabaseService) {}

  async summary() {
    const result = await this.database.db.execute<Record<string, number>>(sql`
      select
        (select count(*)::int from m_products) as products_total,
        (select count(*)::int from m_products where is_active) as products_active,
        (select count(*)::int from m_users) as users_total,
        (select count(*)::int from m_users where is_active) as users_active,
        (select count(*)::int from m_roles where is_active) as roles_total,
        (select count(*)::int from m_permissions where is_active) as permissions_total,
        (select count(*)::int from m_menus where is_active) as menus_total
    `);
    const row = result.rows[0] ?? {};
    const value = (key: string) => Number(row[key] ?? 0);
    return {
      products: { total: value('products_total'), active: value('products_active') },
      users: { total: value('users_total'), active: value('users_active') },
      roles: { total: value('roles_total') },
      permissions: { total: value('permissions_total') },
      menus: { total: value('menus_total') },
    };
  }
}
