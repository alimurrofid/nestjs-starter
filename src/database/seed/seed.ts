import { hash as argonHash } from 'argon2';
import { and, eq, inArray, isNull } from 'drizzle-orm';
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

const PERMISSION_DEFS: {
  code: string;
  name: string;
  group: string;
  description: string;
}[] = [
  {
    code: 'dashboard.view',
    name: 'Melihat dashboard',
    group: 'dashboard',
    description: 'Akses halaman dashboard',
  },
  {
    code: 'products.view',
    name: 'Melihat produk',
    group: 'products',
    description: 'Melihat daftar dan detail produk',
  },
  {
    code: 'products.create',
    name: 'Menambah produk',
    group: 'products',
    description: 'Membuat produk baru',
  },
  {
    code: 'products.update',
    name: 'Mengubah produk',
    group: 'products',
    description: 'Mengubah data produk',
  },
  {
    code: 'products.delete',
    name: 'Menghapus produk',
    group: 'products',
    description: 'Menghapus produk secara permanen',
  },
  {
    code: 'settings.users.view',
    name: 'Melihat user',
    group: 'settings.users',
    description: 'Melihat data user',
  },
  {
    code: 'settings.users.create',
    name: 'Menambah user',
    group: 'settings.users',
    description: 'Membuat user baru',
  },
  {
    code: 'settings.users.update',
    name: 'Mengubah user',
    group: 'settings.users',
    description: 'Mengubah data user',
  },
  {
    code: 'settings.users.delete',
    name: 'Menghapus user',
    group: 'settings.users',
    description: 'Menghapus user secara permanen',
  },
  {
    code: 'settings.roles.view',
    name: 'Melihat role',
    group: 'settings.roles',
    description: 'Melihat data role',
  },
  {
    code: 'settings.roles.create',
    name: 'Menambah role',
    group: 'settings.roles',
    description: 'Membuat role baru',
  },
  {
    code: 'settings.roles.update',
    name: 'Mengubah role',
    group: 'settings.roles',
    description: 'Mengubah data role',
  },
  {
    code: 'settings.roles.delete',
    name: 'Menghapus role',
    group: 'settings.roles',
    description: 'Menghapus role secara permanen',
  },
  {
    code: 'settings.permissions.view',
    name: 'Melihat permission',
    group: 'settings.permissions',
    description: 'Melihat data permission',
  },
  {
    code: 'settings.permissions.create',
    name: 'Menambah permission',
    group: 'settings.permissions',
    description: 'Membuat permission baru',
  },
  {
    code: 'settings.permissions.update',
    name: 'Mengubah permission',
    group: 'settings.permissions',
    description: 'Mengubah data permission',
  },
  {
    code: 'settings.permissions.delete',
    name: 'Menghapus permission',
    group: 'settings.permissions',
    description: 'Menghapus permission secara permanen',
  },
  {
    code: 'settings.role-permissions.view',
    name: 'Melihat role permission',
    group: 'settings.role-permissions',
    description: 'Melihat matriks role permission',
  },
  {
    code: 'settings.role-permissions.update',
    name: 'Mengubah role permission',
    group: 'settings.role-permissions',
    description: 'Mengubah permission role',
  },
  {
    code: 'settings.user-access.view',
    name: 'Melihat user access',
    group: 'settings.user-access',
    description: 'Melihat akses user',
  },
  {
    code: 'settings.user-access.update',
    name: 'Mengubah user access',
    group: 'settings.user-access',
    description: 'Mengubah role dan permission langsung user',
  },
  {
    code: 'settings.menus.view',
    name: 'Melihat menu',
    group: 'settings.menus',
    description: 'Melihat data menu',
  },
  {
    code: 'settings.menus.create',
    name: 'Menambah menu',
    group: 'settings.menus',
    description: 'Membuat menu baru',
  },
  {
    code: 'settings.menus.update',
    name: 'Mengubah menu',
    group: 'settings.menus',
    description: 'Mengubah data menu',
  },
  {
    code: 'settings.menus.delete',
    name: 'Menghapus menu',
    group: 'settings.menus',
    description: 'Menghapus menu dan subtree-nya',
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
    description: 'Akses penuh ke seluruh sistem',
    isSuperAdmin: true,
    permissions: PERMISSION_DEFS.map((p) => p.code),
  },
  {
    code: 'admin',
    name: 'Admin',
    description: 'Administrator operasional',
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
    description: 'Pengguna biasa',
    isSuperAdmin: false,
    permissions: ['dashboard.view'],
  },
];

const USER_DEFS: { username: string; name: string; role: string }[] = [
  { username: 'superadmin', name: 'Super Admin', role: 'super-admin' },
  { username: 'admin', name: 'Admin', role: 'admin' },
  { username: 'user', name: 'User', role: 'user' },
];

// The seed password is a fixed development default and
// must not be configurable through an environment variable.
const SEED_PASSWORD = 'password';

interface MenuSeedNode {
  code: string;
  name: string;
  url: string | null;
  icon: string | null;
  sortOrder: number;
  permission: string | null;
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
    permission: null,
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
  'Makanan Instan',
  'Minuman',
  'Sembako',
  'Snack',
  'Dairy',
  'Bumbu Dapur',
];
const PRODUCT_UNITS = ['pcs', 'dus', 'karton', 'kg', 'pack'];

async function main(): Promise<void> {
  const pool = new Pool({
    connectionString: databaseEnv.DATABASE_URL,
    ssl: databaseEnv.DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
  });
  const poolDb = drizzle(pool);

  try {
    await poolDb.transaction(async (tx) => {
      const db = tx;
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
        const existingIdSet = new Set(existingLinks.map((row) => row.permissionId));
        const toAdd = wantedIds.filter((id) => !existingIdSet.has(id));
        const toRemove = [...existingIdSet].filter((id) => !wantedIdSet.has(id));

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
            .values(toAdd.map((permissionId) => ({ roleId, permissionId })))
            .onConflictDoNothing();
        }
      }

      console.log('Seeding users...');
      const passwordHash = await argonHash(SEED_PASSWORD, {
        type: 2,
        memoryCost: 65_536,
        timeCost: 3,
        parallelism: 1,
      });
      console.warn(
        'WARNING: seluruh user seed memakai password default password. Ganti lewat menu ubah password setelah login pertama.',
      );
      const userIdByUsername = new Map<string, number>();
      for (const def of USER_DEFS) {
        const [existing] = await db
          .select()
          .from(users)
          .where(eq(users.username, def.username))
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
            })
            .returning({ id: users.id });
          userId = created.id;
        }
        userIdByUsername.set(def.username, userId);

        const roleId = roleIdByCode.get(def.role);
        // Idempotent: the seed defines exactly one role per seeded user.
        const existingRoles = await db
          .select({ roleId: userRoles.roleId })
          .from(userRoles)
          .where(eq(userRoles.userId, userId));
        const existingRoleIdSet = new Set(existingRoles.map((row) => row.roleId));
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
            .values({ userId, roleId })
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
        const permissionId =
          'permission' in def && def.permission
            ? permissionIdByCode.get(def.permission)
            : undefined;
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
              permissionId: permissionId ?? null,
              sortOrder: def.sortOrder,
              isActive: true,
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
              permissionId: permissionId ?? null,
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

      console.log('Backfilling audit columns...');
      const superAdminId = userIdByUsername.get('superadmin') ?? null;
      if (superAdminId !== null) {
        await db
          .update(users)
          .set({ createdBy: superAdminId, updatedBy: superAdminId })
          .where(isNull(users.createdBy));
        await db
          .update(roles)
          .set({ createdBy: superAdminId, updatedBy: superAdminId })
          .where(isNull(roles.createdBy));
        await db
          .update(permissions)
          .set({ createdBy: superAdminId, updatedBy: superAdminId })
          .where(isNull(permissions.createdBy));
        await db
          .update(menus)
          .set({ createdBy: superAdminId, updatedBy: superAdminId })
          .where(isNull(menus.createdBy));
        await db
          .update(rolePermissions)
          .set({ createdBy: superAdminId, updatedBy: superAdminId })
          .where(isNull(rolePermissions.createdBy));
        await db
          .update(userRoles)
          .set({ createdBy: superAdminId, updatedBy: superAdminId })
          .where(isNull(userRoles.createdBy));
      }

      console.log('Seeding products...');
      const existingProducts = await db
        .select({ code: products.code })
        .from(products);
      const existingCodes = new Set(existingProducts.map((p) => p.code));
      const productRows = [];
      for (let i = 1; i <= 100; i += 1) {
        const code = `SKU-${String(i).padStart(3, '0')}`;
        if (existingCodes.has(code)) continue;
        const nameIndex = (i - 1) % PRODUCT_NAMES.length;
        const brandIndex = (i - 1) % PRODUCT_BRANDS.length;
        const categoryIndex = (i - 1) % PRODUCT_CATEGORIES.length;
        const unitIndex = (i - 1) % PRODUCT_UNITS.length;
        productRows.push({
          code,
          name: `${PRODUCT_NAMES[nameIndex]} ${Math.floor((i - 1) / PRODUCT_NAMES.length) + 1 > 1 ? `Varian ${Math.floor((i - 1) / PRODUCT_NAMES.length) + 1}` : ''}`.trim(),
          brand: PRODUCT_BRANDS[brandIndex],
          category: PRODUCT_CATEGORIES[categoryIndex],
          unit: PRODUCT_UNITS[unitIndex],
          description: `Produk contoh ${code}`,
          price: String(1500 + ((i * 1375) % 45000)),
          stock: (i * 7) % 200,
          isActive: i % 10 !== 0,
          createdBy: superAdminId,
          updatedBy: superAdminId,
        });
      }
      if (productRows.length > 0) {
        await db.insert(products).values(productRows);
      }
      if (superAdminId !== null) {
        await db
          .update(products)
          .set({ createdBy: superAdminId, updatedBy: superAdminId })
          .where(isNull(products.createdBy));
      }

      console.log('Seed selesai.');
    });
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Seed gagal:', error);
  process.exit(1);
});
