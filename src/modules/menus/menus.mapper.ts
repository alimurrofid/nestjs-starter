import type { MenuRow } from '../../database/schema/index.js';

export interface MenuNode {
  m_menus_id: number;
  code: string;
  name: string;
  url: string | null;
  icon: string | null;
  parent_id: number | null;
  sort_order: number;
  permission_id: number | null;
  permission_code: string | null;
  is_active: boolean;
  children: MenuNode[];
}

export interface MenuTreeRow {
  id: number;
  code: string;
  name: string;
  url: string | null;
  icon: string | null;
  parentId: number | null;
  sortOrder: number;
  permissionId: number | null;
  permissionCode: string | null;
  permissionIsActive: boolean;
  isActive: boolean;
}

export function toMenuNode(
  row: Pick<
    MenuRow,
    'id' | 'code' | 'name' | 'url' | 'icon' | 'parentId' | 'sortOrder' | 'permissionId' | 'isActive'
  >,
  permissionCode: string | null,
  children: MenuNode[] = [],
): MenuNode {
  return {
    m_menus_id: row.id,
    code: row.code,
    name: row.name,
    url: row.url,
    icon: row.icon,
    parent_id: row.parentId,
    sort_order: row.sortOrder,
    permission_id: row.permissionId,
    permission_code: permissionCode,
    is_active: row.isActive,
    children,
  };
}
