-- Pivot rows are reconciled in place. Preserve the original creator when the
-- updated_by column is introduced and keep updated_at in sync on future updates.
UPDATE "r_user_roles" SET "updated_by" = "created_by" WHERE "updated_by" IS NULL;--> statement-breakpoint
UPDATE "r_role_permissions" SET "updated_by" = "created_by" WHERE "updated_by" IS NULL;--> statement-breakpoint
UPDATE "r_user_permissions" SET "updated_by" = "created_by" WHERE "updated_by" IS NULL;--> statement-breakpoint
CREATE TRIGGER "trg_user_roles_updated_at" BEFORE UPDATE ON "r_user_roles" FOR EACH ROW EXECUTE FUNCTION "fn_set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "trg_role_permissions_updated_at" BEFORE UPDATE ON "r_role_permissions" FOR EACH ROW EXECUTE FUNCTION "fn_set_updated_at"();--> statement-breakpoint
CREATE TRIGGER "trg_user_permissions_updated_at" BEFORE UPDATE ON "r_user_permissions" FOR EACH ROW EXECUTE FUNCTION "fn_set_updated_at"();--> statement-breakpoint
DROP VIEW IF EXISTS "v_user_effective_permissions";--> statement-breakpoint
CREATE OR REPLACE VIEW "v_user_permissions" AS
SELECT DISTINCT
  u."id" AS "user_id",
  u."username",
  u."name",
  u."email",
  p."id" AS "permission_id",
  p."code" AS "permission_code",
  p."name" AS "permission_name",
  p."description" AS "permission_description",
  TRUE AS "is_allow_permission",
  up."updated_at" AS "permission_update",
  'USER_LEVEL'::varchar AS "permission_source"
FROM "m_users" u
JOIN "r_user_permissions" up
  ON up."user_id" = u."id"
JOIN "m_permissions" p
  ON p."id" = up."permission_id"
 AND p."is_active" = TRUE
WHERE u."is_active" = TRUE

UNION

SELECT DISTINCT
  u."id" AS "user_id",
  u."username",
  u."name",
  u."email",
  p."id" AS "permission_id",
  p."code" AS "permission_code",
  p."name" AS "permission_name",
  p."description" AS "permission_description",
  TRUE AS "is_allow_permission",
  rp."updated_at" AS "permission_update",
  'ROLE_LEVEL'::varchar AS "permission_source"
FROM "m_users" u
JOIN "r_user_roles" ur
  ON ur."user_id" = u."id"
JOIN "m_roles" r
  ON r."id" = ur."role_id"
 AND r."is_active" = TRUE
JOIN "r_role_permissions" rp
  ON rp."role_id" = r."id"
JOIN "m_permissions" p
  ON p."id" = rp."permission_id"
 AND p."is_active" = TRUE
WHERE u."is_active" = TRUE
  AND NOT EXISTS (
    SELECT 1
    FROM "r_user_permissions" direct
    WHERE direct."user_id" = u."id"
      AND direct."permission_id" = p."id"
  );--> statement-breakpoint
CREATE OR REPLACE VIEW "v_user_menu_access" AS
SELECT DISTINCT
  u."id" AS "user_id",
  u."username",
  m."id" AS "menu_id",
  m."code" AS "menu_code",
  m."name" AS "menu_name",
  m."url",
  m."icon",
  m."parent_id",
  m."sort_order",
  p."id" AS "permission_id",
  p."code" AS "permission_code",
  p."name" AS "permission_name",
  CASE
    WHEN m."permission_id" IS NULL THEN TRUE
    WHEN p."id" IS NULL THEN FALSE
    WHEN EXISTS (
      SELECT 1
      FROM "r_user_permissions" up
      WHERE up."user_id" = u."id"
        AND up."permission_id" = p."id"
    ) THEN TRUE
    WHEN EXISTS (
      SELECT 1
      FROM "r_user_roles" ur
      JOIN "m_roles" r
        ON r."id" = ur."role_id"
       AND r."is_active" = TRUE
      JOIN "r_role_permissions" rp
        ON rp."role_id" = r."id"
       AND rp."permission_id" = p."id"
      WHERE ur."user_id" = u."id"
    ) THEN TRUE
    ELSE FALSE
  END AS "is_allowed",
  CASE
    WHEN m."permission_id" IS NULL THEN NULL
    WHEN p."id" IS NULL THEN NULL
    WHEN EXISTS (
      SELECT 1
      FROM "r_user_permissions" up
      WHERE up."user_id" = u."id"
        AND up."permission_id" = p."id"
    ) THEN 'USER_LEVEL'::varchar
    WHEN EXISTS (
      SELECT 1
      FROM "r_user_roles" ur
      JOIN "m_roles" r
        ON r."id" = ur."role_id"
       AND r."is_active" = TRUE
      JOIN "r_role_permissions" rp
        ON rp."role_id" = r."id"
       AND rp."permission_id" = p."id"
      WHERE ur."user_id" = u."id"
    ) THEN 'ROLE_LEVEL'::varchar
    ELSE NULL
  END AS "permission_source"
FROM "m_users" u
CROSS JOIN "m_menus" m
LEFT JOIN "m_permissions" p
  ON p."id" = m."permission_id"
 AND p."is_active" = TRUE
WHERE u."is_active" = TRUE
  AND m."is_active" = TRUE;--> statement-breakpoint
DO $$
DECLARE
  old_code text;
  new_code text;
  old_permission_id bigint;
  new_permission_id bigint;
BEGIN
  FOR old_code IN
    SELECT unnest(ARRAY[
      'master.products.view',
      'master.products.create',
      'master.products.update',
      'master.products.delete'
    ])
  LOOP
    new_code := replace(old_code, 'master.products.', 'products.');

    SELECT p."id" INTO old_permission_id
    FROM "m_permissions" p
    WHERE p."code" = old_code
    LIMIT 1;

    IF old_permission_id IS NULL THEN
      CONTINUE;
    END IF;

    SELECT p."id" INTO new_permission_id
    FROM "m_permissions" p
    WHERE p."code" = new_code
    LIMIT 1;

    IF new_permission_id IS NULL THEN
      UPDATE "m_permissions"
      SET "code" = new_code,
          "group_name" = 'products',
          "updated_at" = now()
      WHERE "id" = old_permission_id;
    ELSE
      INSERT INTO "r_role_permissions"
        ("role_id", "permission_id", "created_at", "created_by", "updated_at", "updated_by")
      SELECT "role_id", new_permission_id, "created_at", "created_by", "updated_at", "updated_by"
      FROM "r_role_permissions"
      WHERE "permission_id" = old_permission_id
      ON CONFLICT ("role_id", "permission_id") DO NOTHING;

      INSERT INTO "r_user_permissions"
        ("user_id", "permission_id", "created_at", "created_by", "updated_at", "updated_by")
      SELECT "user_id", new_permission_id, "created_at", "created_by", "updated_at", "updated_by"
      FROM "r_user_permissions"
      WHERE "permission_id" = old_permission_id
      ON CONFLICT ("user_id", "permission_id") DO NOTHING;

      DELETE FROM "r_role_permissions" WHERE "permission_id" = old_permission_id;
      DELETE FROM "r_user_permissions" WHERE "permission_id" = old_permission_id;
      UPDATE "m_menus" SET "permission_id" = new_permission_id WHERE "permission_id" = old_permission_id;
      DELETE FROM "m_permissions" WHERE "id" = old_permission_id;
    END IF;
  END LOOP;

  UPDATE "m_permissions"
  SET "group_name" = 'products',
      "updated_at" = now()
  WHERE "code" IN ('products.view', 'products.create', 'products.update', 'products.delete');
END $$;--> statement-breakpoint
