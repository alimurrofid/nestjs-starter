import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  entry: ['src/scripts/*.ts', 'test/**/*.ts'],
  project: ['src/**/*.ts', 'test/**/*.ts', '*.ts'],
  ignoreDependencies: [
    // Default NestJS starter dev dependencies kept for stack compatibility.
    'source-map-support',
    'testcontainers',
  ],
  ignoreIssues: {
    // Public starter helpers/types intentionally exported alongside schemas/decorators.
    'src/common/decorators/permissions.decorator.ts': ['exports'],
    'src/modules/menus/menus.dto.ts': ['exports'],
    'src/common/dto/bulk-delete.dto.ts': ['types'],
    'src/common/mappers/user.mapper.ts': ['types'],
    'src/config/database-env.ts': ['types'],
    'src/config/env.ts': ['types'],
  },
  ignoreExportsUsedInFile: true,
};

export default config;
