import { hash as argonHash } from 'argon2';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { databaseEnv } from '../../config/database-env.js';
import {
  menus,
  permissions,
  products,
  rolePermissions,
  roles,
  userRoles,
  users,
} from '../schema/index.js';
import { buildProductCodeSet } from './product-codes.js';

const PERMISSION_DEFS: {
  code: string;
  name: string;
  group: string;
  description: string;
}[] = [
  {
    code: 'dashboard.view',
    name: 'View dashboard',
    group: 'dashboard',
    description: 'Access the dashboard page',
  },
  {
    code: 'products.view',
    name: 'View products',
    group: 'products',
    description: 'View product list and details',
  },
  {
    code: 'products.create',
    name: 'Create products',
    group: 'products',
    description: 'Create new products',
  },
  {
    code: 'products.update',
    name: 'Update products',
    group: 'products',
    description: 'Update product records',
  },
  {
    code: 'products.delete',
    name: 'Delete products',
    group: 'products',
    description: 'Permanently delete products',
  },
  {
    code: 'settings.users.view',
    name: 'View users',
    group: 'settings.users',
    description: 'View user records',
  },
  {
    code: 'settings.users.create',
    name: 'Create users',
    group: 'settings.users',
    description: 'Create new users',
  },
  {
    code: 'settings.users.update',
    name: 'Update users',
    group: 'settings.users',
    description: 'Update user records',
  },
  {
    code: 'settings.users.delete',
    name: 'Delete users',
    group: 'settings.users',
    description: 'Permanently delete users',
  },
  {
    code: 'settings.roles.view',
    name: 'View roles',
    group: 'settings.roles',
    description: 'View role records',
  },
  {
    code: 'settings.roles.create',
    name: 'Create roles',
    group: 'settings.roles',
    description: 'Create new roles',
  },
  {
    code: 'settings.roles.update',
    name: 'Update roles',
    group: 'settings.roles',
    description: 'Update role records',
  },
  {
    code: 'settings.roles.delete',
    name: 'Delete roles',
    group: 'settings.roles',
    description: 'Permanently delete roles',
  },
  {
    code: 'settings.permissions.view',
    name: 'View permissions',
    group: 'settings.permissions',
    description: 'View permission records',
  },
  {
    code: 'settings.permissions.create',
    name: 'Create permissions',
    group: 'settings.permissions',
    description: 'Create new permissions',
  },
  {
    code: 'settings.permissions.update',
    name: 'Update permissions',
    group: 'settings.permissions',
    description: 'Update permission records',
  },
  {
    code: 'settings.permissions.delete',
    name: 'Delete permissions',
    group: 'settings.permissions',
    description: 'Permanently delete permissions',
  },
  {
    code: 'settings.role-permissions.view',
    name: 'View role permissions',
    group: 'settings.role-permissions',
    description: 'View the role permission matrix',
  },
  {
    code: 'settings.role-permissions.update',
    name: 'Update role permissions',
    group: 'settings.role-permissions',
    description: 'Update role permission assignments',
  },
  {
    code: 'settings.user-access.view',
    name: 'View user access',
    group: 'settings.user-access',
    description: 'View user access assignments',
  },
  {
    code: 'settings.user-access.update',
    name: 'Update user access',
    group: 'settings.user-access',
    description: 'Update user roles and direct permissions',
  },
  {
    code: 'settings.menus.view',
    name: 'View menus',
    group: 'settings.menus',
    description: 'View menu records',
  },
  {
    code: 'settings.menus.create',
    name: 'Create menus',
    group: 'settings.menus',
    description: 'Create new menus',
  },
  {
    code: 'settings.menus.update',
    name: 'Update menus',
    group: 'settings.menus',
    description: 'Update menu records',
  },
  {
    code: 'settings.menus.delete',
    name: 'Delete menus',
    group: 'settings.menus',
    description: 'Delete menus and their subtrees',
  },
];

const ROLE_DEFS: {
  code: string;
  name: string;
  description: string;
  isSuperAdmin: boolean;
  permissions: string[];
}[] = [
  {
    code: 'super-admin',
    name: 'Super Admin',
    description: 'Full access to the entire system',
    isSuperAdmin: true,
    permissions: PERMISSION_DEFS.map((p) => p.code),
  },
  {
    code: 'admin',
    name: 'Admin',
    description: 'Operations administrator',
    isSuperAdmin: false,
    permissions: [
      'dashboard.view',
      'products.view',
      'products.create',
      'products.update',
      'products.delete',
      'settings.users.view',
      'settings.users.update',
      'settings.roles.view',
      'settings.roles.update',
      'settings.permissions.view',
      'settings.permissions.update',
      'settings.role-permissions.view',
      'settings.role-permissions.update',
      'settings.user-access.view',
      'settings.user-access.update',
      'settings.menus.view',
      'settings.menus.update',
    ],
  },
  {
    code: 'user',
    name: 'User',
    description: 'Standard user',
    isSuperAdmin: false,
    permissions: ['dashboard.view'],
  },
];

const USER_DEFS: { username: string; name: string; role: string }[] = [
  { username: 'superadmin', name: 'Super Admin', role: 'super-admin' },
  { username: 'admin', name: 'Admin', role: 'admin' },
  { username: 'user', name: 'User', role: 'user' },
];

// Local demo default. Production must provide SEED_PASSWORD explicitly and
// opt in with ALLOW_SEED=true.
const DEV_SEED_PASSWORD = 'password';

interface MenuSeedNode {
  code: string;
  name: string;
  url: string | null;
  icon: string | null;
  sortOrder: number;
  permission: string;
  children?: MenuSeedNode[];
}

const MENU_DEFS: MenuSeedNode[] = [
  {
    code: 'dashboard',
    name: 'Dashboard',
    url: '/dashboard',
    icon: 'LayoutDashboard',
    sortOrder: 1,
    permission: 'dashboard.view',
  },
  {
    code: 'products',
    name: 'Products',
    url: '/products',
    icon: 'Package',
    sortOrder: 2,
    permission: 'products.view',
  },
  {
    code: 'settings',
    name: 'Settings',
    url: null,
    icon: 'Settings',
    sortOrder: 3,
    permission: 'settings.users.view',
    children: [
      {
        code: 'settings.users',
        name: 'Users',
        url: '/settings/users',
        icon: 'Users',
        sortOrder: 1,
        permission: 'settings.users.view',
      },
      {
        code: 'settings.roles',
        name: 'Roles',
        url: '/settings/roles',
        icon: 'ShieldCheck',
        sortOrder: 2,
        permission: 'settings.roles.view',
      },
      {
        code: 'settings.permissions',
        name: 'Permissions',
        url: '/settings/permissions',
        icon: 'KeyRound',
        sortOrder: 3,
        permission: 'settings.permissions.view',
      },
      {
        code: 'settings.role-permissions',
        name: 'Role Permissions',
        url: '/settings/role-permissions',
        icon: 'ShieldPlus',
        sortOrder: 4,
        permission: 'settings.role-permissions.view',
      },
      {
        code: 'settings.user-access',
        name: 'User Access',
        url: '/settings/user-access',
        icon: 'UserCog',
        sortOrder: 5,
        permission: 'settings.user-access.view',
      },
      {
        code: 'settings.menus',
        name: 'Menus',
        url: '/settings/menus',
        icon: 'Menu',
        sortOrder: 6,
        permission: 'settings.menus.view',
      },
    ],
  },
];

const PRODUCT_BRANDS = [
  'Indofood',
  'Mayora',
  'Unilever',
  'P&G',
  'Wings',
  'Aqua',
  'Teh Botol Sosro',
  'Pocari Sweat',
];
const PRODUCT_NAMES = [
  'Indomie Goreng',
  'Mie Sedaap Goreng',
  'Super Mie',
  'Sarimi',
  'Pop Mie',
  'Teh Botol Sosro',
  'Aqua Botol 600ml',
  'Pocari Sweat',
  'Frestea',
  'Ultra Milk',
  'Beras Pandan Wangi 5kg',
  'Minyak Goreng Bimoli 2L',
  'Gula Pasir Premium 1kg',
  'Telur Ayam Negeri 1kg',
  'Gula Jawa Curah',
  'Kopi Kapal Api 200g',
  'Susu UHT full cream 1L',
  'Roti Tawar Tjiwi',
  'Kecap Manis ABC 275ml',
  'Saos Tomat Botol',
  'Mie Instan Cup',
  'Kerupuk Udang',
  'Chitato Original',
  'Qtela Chips',
  'Lays Original',
  'Roma Biskuit',
  'Kopiko',
  'Ovaltine',
];
const PRODUCT_CATEGORIES = [
  'Instant Food',
  'Beverages',
  'Groceries',
  'Snacks',
  'Dairy',
  'Seasoning',
];
const PRODUCT_UNITS = ['pcs', 'box', 'carton', 'kg', 'pack'];

async function main(): Promise<void> {
  if (
    databaseEnv.NODE_ENV === 'production' &&
    process.env.ALLOW_SEED !== 'true'
  ) {
    throw new Error(
      'Refusing to seed a production database. Set ALLOW_SEED=true only if intentional.',
    );
  }
  const seedPassword =
    process.env.SEED_PASSWORD ??
    (databaseEnv.NODE_ENV === 'production' ? undefined : DEV_SEED_PASSWORD);
  if (!seedPassword) {
    throw new Error('SEED_PASSWORD is required when seeding in production.');
  }
  if (databaseEnv.NODE_ENV === 'production' && seedPassword.length < 12) {
    throw new Error(
      'SEED_PASSWORD must be at least 12 characters when seeding in production.',
    );
  }

  const pool = new Pool({
    connectionString: databaseEnv.DATABASE_URL,
    ssl: databaseEnv.DATABASE_SSL
      ? { rejectUnauthorized: databaseEnv.DATABASE_SSL_REJECT_UNAUTHORIZED }
      : undefined,
  });
  const poolDb = drizzle(pool);

  try {
    await poolDb.transaction(async (tx) => {
      const db = tx;

      console.log('Seeding users...');
      const passwordHash = await argonHash(seedPassword, {
        type: 2,
        memoryCost: 65_536,
        timeCost: 3,
        parallelism: 1,
      });
      console.warn(
        'WARNING: all seeded users share the same seed password. Change it after the first sign-in.',
      );
      const userIdByUsername = new Map<string, number>();
      let superAdminId: number | null = null;
      for (const def of USER_DEFS) {
        const [existing] = await db
          .select()
          .from(users)
          .where(sql`lower(${users.username}) = ${def.username.toLowerCase()}`)
          .limit(1);
        let userId: number;
        if (existing) {
          userId = existing.id;
        } else {
          const [created] = await db
            .insert(users)
            .values({
              name: def.name,
              username: def.username,
              email: `${def.username}@example.com`,
              passwordHash,
              isActive: true,
              createdBy: superAdminId,
            })
            .returning({ id: users.id });
          userId = created.id;
        }
        userIdByUsername.set(def.username, userId);
        if (def.username === 'superadmin') {
          superAdminId = userId;
        }
      }

      console.log('Seeding permissions...');
      const permissionIdByCode = new Map<string, number>();
      const existingPermissions = await db.select().from(permissions);
      for (const def of PERMISSION_DEFS) {
        const existing = existingPermissions.find((p) => p.code === def.code);
        if (existing) {
          const needsUpdate =
            existing.name !== def.name ||
            existing.groupName !== def.group ||
            existing.description !== def.description ||
            !existing.isActive;
          if (needsUpdate) {
            await db
              .update(permissions)
              .set({
                name: def.name,
                groupName: def.group,
                description: def.description,
                isActive: true,
              })
              .where(eq(permissions.id, existing.id));
          }
          permissionIdByCode.set(def.code, existing.id);
          continue;
        }
        const [created] = await db
          .insert(permissions)
          .values({
            code: def.code,
            name: def.name,
            groupName: def.group,
            description: def.description,
            createdBy: superAdminId,
          })
          .returning({ id: permissions.id });
        permissionIdByCode.set(def.code, created.id);
      }

      console.log('Seeding roles...');
      const roleIdByCode = new Map<string, number>();
      for (const def of ROLE_DEFS) {
        const [existing] = await db
          .select()
          .from(roles)
          .where(eq(roles.code, def.code))
          .limit(1);
        let roleId: number;
        if (existing) {
          roleId = existing.id;
          const needsUpdate =
            existing.name !== def.name ||
            existing.description !== def.description ||
            !existing.isActive ||
            existing.isSuperAdmin !== def.isSuperAdmin;
          if (needsUpdate) {
            await db
              .update(roles)
              .set({
                name: def.name,
                description: def.description,
                isActive: true,
                isSuperAdmin: def.isSuperAdmin,
              })
              .where(eq(roles.id, roleId));
          }
        } else {
          const [created] = await db
            .insert(roles)
            .values({
              code: def.code,
              name: def.name,
              description: def.description,
              isActive: true,
              isSuperAdmin: def.isSuperAdmin,
              createdBy: superAdminId,
            })
            .returning({ id: roles.id });
          roleId = created.id;
        }
        roleIdByCode.set(def.code, roleId);

        const wantedIds = def.permissions
          .map((code) => permissionIdByCode.get(code))
          .filter((id): id is number => typeof id === 'number');
        const wantedIdSet = new Set(wantedIds);
        const existingLinks = await db
          .select({ permissionId: rolePermissions.permissionId })
          .from(rolePermissions)
          .where(eq(rolePermissions.roleId, roleId));
        const existingIdSet = new Set(
          existingLinks.map((row) => row.permissionId),
        );
        const toAdd = wantedIds.filter((id) => !existingIdSet.has(id));
        const toRemove = [...existingIdSet].filter(
          (id) => !wantedIdSet.has(id),
        );

        if (toRemove.length > 0) {
          await db
            .delete(rolePermissions)
            .where(
              and(
                eq(rolePermissions.roleId, roleId),
                inArray(rolePermissions.permissionId, toRemove),
              ),
            );
        }
        if (toAdd.length > 0) {
          await db
            .insert(rolePermissions)
            .values(
              toAdd.map((permissionId) => ({
                roleId,
                permissionId,
                createdBy: superAdminId,
              })),
            )
            .onConflictDoNothing();
        }
      }

      console.log('Assigning user roles...');
      for (const def of USER_DEFS) {
        const userId = userIdByUsername.get(def.username);
        if (userId === undefined) continue;

        const roleId = roleIdByCode.get(def.role);
        // Idempotent: the seed defines exactly one role per seeded user.
        const existingRoles = await db
          .select({ roleId: userRoles.roleId })
          .from(userRoles)
          .where(eq(userRoles.userId, userId));
        const existingRoleIdSet = new Set(
          existingRoles.map((row) => row.roleId),
        );
        const wantedRoleIdSet = new Set(roleId === undefined ? [] : [roleId]);
        const rolesToRemove = [...existingRoleIdSet].filter(
          (id) => !wantedRoleIdSet.has(id),
        );

        if (rolesToRemove.length > 0) {
          await db
            .delete(userRoles)
            .where(
              and(
                eq(userRoles.userId, userId),
                inArray(userRoles.roleId, rolesToRemove),
              ),
            );
        }
        if (roleId !== undefined && !existingRoleIdSet.has(roleId)) {
          await db
            .insert(userRoles)
            .values({ userId, roleId, createdBy: superAdminId })
            .onConflictDoNothing();
        }
      }

      console.log('Seeding menus...');
      const menuIdByCode = new Map<string, number>();
      const existingMenus = await db.select().from(menus);
      for (const def of existingMenus) {
        menuIdByCode.set(def.code, def.id);
      }

      async function seedMenu(
        def: MenuSeedNode,
        parentId: number | null,
      ): Promise<number> {
        const permissionId = permissionIdByCode.get(def.permission);
        if (permissionId === undefined) {
          throw new Error(
            `Permission ${def.permission} for menu ${def.code} was not found.`,
          );
        }
        let menuId = menuIdByCode.get(def.code);
        if (menuId === undefined) {
          const [created] = await db
            .insert(menus)
            .values({
              code: def.code,
              name: def.name,
              url: def.url,
              icon: def.icon,
              parentId,
              permissionId,
              sortOrder: def.sortOrder,
              isActive: true,
              createdBy: superAdminId,
            })
            .returning({ id: menus.id });
          menuId = created.id;
          menuIdByCode.set(def.code, menuId);
        } else {
          await db
            .update(menus)
            .set({
              name: def.name,
              url: def.url,
              icon: def.icon,
              parentId,
              permissionId,
              sortOrder: def.sortOrder,
            })
            .where(eq(menus.id, menuId));
        }
        if (def.children) {
          for (const child of def.children) {
            await seedMenu(child, menuId);
          }
        }
        return menuId;
      }
      for (const def of MENU_DEFS) {
        await seedMenu(def, null);
      }

      // Remove the old nested Master > Products menu from pre-fix databases.
      const [legacyProducts] = await db
        .select({ id: menus.id })
        .from(menus)
        .where(eq(menus.code, 'master.products'))
        .limit(1);
      if (legacyProducts) {
        await db.delete(menus).where(eq(menus.id, legacyProducts.id));
      }

      const [legacyMaster] = await db
        .select({ id: menus.id })
        .from(menus)
        .where(eq(menus.code, 'master'))
        .limit(1);
      if (legacyMaster) {
        const [remainingChild] = await db
          .select({ id: menus.id })
          .from(menus)
          .where(eq(menus.parentId, legacyMaster.id))
          .limit(1);
        if (!remainingChild) {
          await db.delete(menus).where(eq(menus.id, legacyMaster.id));
        }
      }

      console.log('Seeding products...');
      const existingProducts = await db
        .select({ code: products.code })
        .from(products);
      const existingCodes = buildProductCodeSet(
        existingProducts.map((p) => p.code),
      );
      const productRows = [];
      for (let i = 1; i <= 100; i += 1) {
        const code = `SKU-${String(i).padStart(3, '0')}`;
        if (existingCodes.has(code.toLowerCase())) continue;
        const nameIndex = (i - 1) % PRODUCT_NAMES.length;
        const brandIndex = (i - 1) % PRODUCT_BRANDS.length;
        const categoryIndex = (i - 1) % PRODUCT_CATEGORIES.length;
        const unitIndex = (i - 1) % PRODUCT_UNITS.length;
        productRows.push({
          code,
          name: `${PRODUCT_NAMES[nameIndex]} ${Math.floor((i - 1) / PRODUCT_NAMES.length) + 1 > 1 ? `Variant ${Math.floor((i - 1) / PRODUCT_NAMES.length) + 1}` : ''}`.trim(),
          brand: PRODUCT_BRANDS[brandIndex],
          category: PRODUCT_CATEGORIES[categoryIndex],
          unit: PRODUCT_UNITS[unitIndex],
          description: `Sample product ${code}`,
          price: String(1500 + ((i * 1375) % 45000)),
          stock: (i * 7) % 200,
          isActive: i % 10 !== 0,
          createdBy: superAdminId,
        });
      }
      if (productRows.length > 0) {
        await db.insert(products).values(productRows);
      }

      console.log('Seed completed.');
    });
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
