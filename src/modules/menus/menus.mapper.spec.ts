import { describe, expect, it } from 'vitest';
import { MenuNodeSchema, toMenuNode } from './menus.mapper.js';

const baseRow = {
  id: 5,
  code: 'settings.users',
  name: 'Users',
  url: '/settings/users',
  icon: 'Users',
  parentId: 3,
  sortOrder: 2,
  permissionId: 11,
  isActive: true,
};

describe('toMenuNode', () => {
  it('maps a menu row to a node with default empty children', () => {
    const node = toMenuNode(baseRow, 'settings.users.view');
    expect(node).toEqual({
      m_menus_id: 5,
      code: 'settings.users',
      name: 'Users',
      url: '/settings/users',
      icon: 'Users',
      parent_id: 3,
      sort_order: 2,
      permission_id: 11,
      permission_code: 'settings.users.view',
      is_active: true,
      children: [],
    });
    expect(MenuNodeSchema.parse(node)).toEqual(node);
  });

  it('preserves nullable fields and supplied children', () => {
    const child = toMenuNode(
      { ...baseRow, id: 6, parentId: 5, url: null, icon: null },
      null,
    );
    const node = toMenuNode(
      { ...baseRow, parentId: null, isActive: false },
      null,
      [child],
    );
    expect(node.parent_id).toBeNull();
    expect(node.permission_code).toBeNull();
    expect(node.is_active).toBe(false);
    expect(node.children).toHaveLength(1);
    expect(node.children[0]?.url).toBeNull();
    expect(node.children[0]?.icon).toBeNull();
  });
});
