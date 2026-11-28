CREATE OR REPLACE FUNCTION "fn_set_updated_at"()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "trg_users_updated_at"
  BEFORE UPDATE ON "m_users"
  FOR EACH ROW EXECUTE FUNCTION "fn_set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "trg_roles_updated_at"
  BEFORE UPDATE ON "m_roles"
  FOR EACH ROW EXECUTE FUNCTION "fn_set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "trg_permissions_updated_at"
  BEFORE UPDATE ON "m_permissions"
  FOR EACH ROW EXECUTE FUNCTION "fn_set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "trg_menus_updated_at"
  BEFORE UPDATE ON "m_menus"
  FOR EACH ROW EXECUTE FUNCTION "fn_set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "trg_products_updated_at"
  BEFORE UPDATE ON "m_products"
  FOR EACH ROW EXECUTE FUNCTION "fn_set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "trg_user_roles_updated_at"
  BEFORE UPDATE ON "r_user_roles"
  FOR EACH ROW EXECUTE FUNCTION "fn_set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "trg_role_permissions_updated_at"
  BEFORE UPDATE ON "r_role_permissions"
  FOR EACH ROW EXECUTE FUNCTION "fn_set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "trg_user_permissions_updated_at"
  BEFORE UPDATE ON "r_user_permissions"
  FOR EACH ROW EXECUTE FUNCTION "fn_set_updated_at"();--> statement-breakpoint
CREATE OR REPLACE VIEW "v_user_permissions" AS
SELECT DISTINCT
  u."m_users_id" AS "user_id",
  u."username",
  u."name",
  u."email",
  p."m_permissions_id" AS "permission_id",
  p."code" AS "permission_code",
  p."name" AS "permission_name",
  p."description" AS "permission_description",
  TRUE AS "is_allow_permission",
  up."updated_at" AS "permission_update",
  'USER_LEVEL'::varchar AS "permission_source"
FROM "m_users" u
JOIN "r_user_permissions" up
  ON up."user_id" = u."m_users_id"
JOIN "m_permissions" p
  ON p."m_permissions_id" = up."permission_id"
 AND p."is_active" = TRUE
WHERE u."is_active" = TRUE

UNION

SELECT DISTINCT
  u."m_users_id" AS "user_id",
  u."username",
  u."name",
  u."email",
  p."m_permissions_id" AS "permission_id",
  p."code" AS "permission_code",
  p."name" AS "permission_name",
  p."description" AS "permission_description",
  TRUE AS "is_allow_permission",
  rp."updated_at" AS "permission_update",
  'ROLE_LEVEL'::varchar AS "permission_source"
FROM "m_users" u
JOIN "r_user_roles" ur
  ON ur."user_id" = u."m_users_id"
JOIN "m_roles" r
  ON r."m_roles_id" = ur."role_id"
 AND r."is_active" = TRUE
JOIN "r_role_permissions" rp
  ON rp."role_id" = r."m_roles_id"
JOIN "m_permissions" p
  ON p."m_permissions_id" = rp."permission_id"
 AND p."is_active" = TRUE
WHERE u."is_active" = TRUE
  AND NOT EXISTS (
    SELECT 1
    FROM "r_user_permissions" direct
    WHERE direct."user_id" = u."m_users_id"
      AND direct."permission_id" = p."m_permissions_id"
  );--> statement-breakpoint
CREATE OR REPLACE VIEW "v_user_menu_access" AS
SELECT DISTINCT
  u."m_users_id" AS "user_id",
  u."username",
  m."m_menus_id" AS "menu_id",
  m."code" AS "menu_code",
  m."name" AS "menu_name",
  m."url",
  m."icon",
  m."parent_id",
  m."sort_order",
  p."m_permissions_id" AS "permission_id",
  p."code" AS "permission_code",
  p."name" AS "permission_name",
  CASE
    WHEN m."permission_id" IS NULL THEN TRUE
    WHEN p."m_permissions_id" IS NULL THEN FALSE
    WHEN EXISTS (
      SELECT 1
      FROM "r_user_permissions" up
      WHERE up."user_id" = u."m_users_id"
        AND up."permission_id" = p."m_permissions_id"
    ) THEN TRUE
    WHEN EXISTS (
      SELECT 1
      FROM "r_user_roles" ur
      JOIN "m_roles" r
        ON r."m_roles_id" = ur."role_id"
       AND r."is_active" = TRUE
      JOIN "r_role_permissions" rp
        ON rp."role_id" = r."m_roles_id"
       AND rp."permission_id" = p."m_permissions_id"
      WHERE ur."user_id" = u."m_users_id"
    ) THEN TRUE
    ELSE FALSE
  END AS "is_allowed",
  CASE
    WHEN m."permission_id" IS NULL THEN NULL
    WHEN EXISTS (
      SELECT 1
      FROM "r_user_permissions" up
      WHERE up."user_id" = u."m_users_id"
        AND up."permission_id" = p."m_permissions_id"
    ) THEN 'USER_LEVEL'
    WHEN EXISTS (
      SELECT 1
      FROM "r_user_roles" ur
      JOIN "m_roles" r
        ON r."m_roles_id" = ur."role_id"
       AND r."is_active" = TRUE
      JOIN "r_role_permissions" rp
        ON rp."role_id" = r."m_roles_id"
       AND rp."permission_id" = p."m_permissions_id"
      WHERE ur."user_id" = u."m_users_id"
    ) THEN 'ROLE_LEVEL'
    ELSE NULL
  END AS "permission_source"
FROM "m_users" u
CROSS JOIN "m_menus" m
LEFT JOIN "m_permissions" p
  ON p."m_permissions_id" = m."permission_id"
 AND p."is_active" = TRUE
WHERE u."is_active" = TRUE
  AND m."is_active" = TRUE;
