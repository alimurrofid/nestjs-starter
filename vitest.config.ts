import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`.
  plugins: [
    swc.vite({ module: { type: 'es6' } }),
    tsconfigPaths(),
  ],
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    exclude: ['**/node_modules/**', 'test/integration/**'],
    coverage: {
      provider: 'v8',
      include: [
        'src/common/query/data-table.ts',
        'src/common/guards/csrf.guard.ts',
        'src/common/guards/app-throttler.guard.ts',
        'src/common/mappers/user.mapper.ts',
        'src/modules/access/access.mapper.ts',
        'src/modules/access/access.service.ts',
        'src/modules/auth/csrf.service.ts',
        'src/modules/auth/token.service.ts',
        'src/modules/rbac/permission.service.ts',
        'src/modules/rbac/menu.service.ts',
      ],
      thresholds: {
        'src/common/query/data-table.ts': {
          lines: 80,
          functions: 80,
          branches: 70,
          statements: 80,
        },
        'src/common/guards/csrf.guard.ts': {
          lines: 80,
          functions: 80,
          branches: 70,
          statements: 80,
        },
        'src/common/guards/app-throttler.guard.ts': {
          lines: 80,
          functions: 80,
          branches: 70,
          statements: 80,
        },
        'src/modules/access/access.service.ts': {
          lines: 80,
          functions: 80,
          branches: 50,
          statements: 80,
        },
        'src/modules/rbac/permission.service.ts': {
          lines: 80,
          functions: 80,
          branches: 70,
          statements: 80,
        },
        'src/modules/rbac/menu.service.ts': {
          lines: 80,
          functions: 80,
          branches: 70,
          statements: 80,
        },
      },
    },
  },
});
