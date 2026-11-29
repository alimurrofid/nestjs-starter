UPDATE "m_menus"
SET "permission_id" = coalesce(
  (SELECT "m_permissions_id" FROM "m_permissions" WHERE "code" = 'settings.users.view' LIMIT 1),
  (SELECT "m_permissions_id" FROM "m_permissions" ORDER BY "m_permissions_id" LIMIT 1)
)
WHERE "permission_id" IS NULL;--> statement-breakpoint
UPDATE "m_permissions"
SET "group_name" = CASE
  WHEN position('.' in "code") > 0 THEN regexp_replace("code", '\.[^.]+$', '')
  ELSE "code"
END
WHERE "group_name" IS NULL;--> statement-breakpoint
UPDATE "m_products" SET "brand" = '-' WHERE "brand" IS NULL;--> statement-breakpoint
UPDATE "m_products" SET "category" = '-' WHERE "category" IS NULL;--> statement-breakpoint
UPDATE "m_products" SET "unit" = 'pcs' WHERE "unit" IS NULL;--> statement-breakpoint
ALTER TABLE "m_menus" ALTER COLUMN "permission_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "m_permissions" ALTER COLUMN "group_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "m_products" ALTER COLUMN "brand" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "m_products" ALTER COLUMN "category" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "m_products" ALTER COLUMN "unit" SET NOT NULL;