CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON m_users
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER trg_roles_updated_at
  BEFORE UPDATE ON m_roles
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER trg_permissions_updated_at
  BEFORE UPDATE ON m_permissions
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER trg_menus_updated_at
  BEFORE UPDATE ON m_menus
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
--> statement-breakpoint
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON m_products
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
--> statement-breakpoint
CREATE OR REPLACE VIEW v_user_effective_permissions AS
SELECT ur.user_id, p.id AS permission_id, p.code AS permission_code, 'role' AS source
FROM r_user_roles ur
JOIN m_roles r ON r.id = ur.role_id
JOIN r_role_permissions rp ON rp.role_id = r.id
JOIN m_permissions p ON p.id = rp.permission_id
WHERE r.is_active
  AND p.is_active

UNION

SELECT up.user_id, p.id AS permission_id, p.code AS permission_code, 'direct' AS source
FROM r_user_permissions up
JOIN m_permissions p ON p.id = up.permission_id
WHERE up.is_allow_permission = true
  AND p.is_active;
