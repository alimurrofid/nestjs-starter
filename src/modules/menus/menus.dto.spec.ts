import { describe, expect, it } from 'vitest';
import { CreateMenuSchema } from './menus.dto.js';

const BASE = {
  code: 'menu.item',
  name: 'Menu Item',
  permission_id: 1,
  sort_order: 0,
};

describe('CreateMenuSchema url validation', () => {
  it('allows relative paths starting with a single slash and null', () => {
    for (const url of ['/', '/dashboard', '/settings/users', null, undefined]) {
      expect(CreateMenuSchema.safeParse({ ...BASE, url }).success).toBe(true);
    }
  });

  it('rejects protocol-relative, backslash-relative, and absolute URLs', () => {
    for (const url of [
      '//evil.com',
      '/\\evil.com',
      '//',
      'http://evil.com',
      'https://evil.com',
      'javascript:alert(1)',
      'dashboard',
    ]) {
      expect(CreateMenuSchema.safeParse({ ...BASE, url }).success).toBe(false);
    }
  });
});
