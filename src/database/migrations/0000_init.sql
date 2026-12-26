CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint

CREATE TABLE "m_menus" (
	"m_menus_id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m_menus_m_menus_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"code" varchar(50) NOT NULL,
	"name" varchar(100) NOT NULL,
	"url" varchar(255),
	"icon" varchar(50),
	"parent_id" bigint,
	"permission_id" bigint NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone,
	"updated_by" bigint,
	CONSTRAINT "ck_menus_url" CHECK ("m_menus"."url" is null or "m_menus"."url" like '/%'),
	CONSTRAINT "ck_menus_not_self_parent" CHECK ("m_menus"."parent_id" is null or "m_menus"."parent_id" <> "m_menus"."m_menus_id")
);
--> statement-breakpoint
CREATE TABLE "m_permissions" (
	"m_permissions_id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m_permissions_m_permissions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"code" varchar(100) NOT NULL,
	"name" varchar(150) NOT NULL,
	"group_name" varchar(100) NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone,
	"updated_by" bigint
);
--> statement-breakpoint
CREATE TABLE "r_role_permissions" (
	"r_role_permissions_id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "r_role_permissions_r_role_permissions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"role_id" bigint NOT NULL,
	"permission_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone,
	"updated_by" bigint
);
--> statement-breakpoint
CREATE TABLE "r_user_permissions" (
	"r_user_permissions_id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "r_user_permissions_r_user_permissions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" bigint NOT NULL,
	"permission_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone,
	"updated_by" bigint
);
--> statement-breakpoint
CREATE TABLE "r_user_roles" (
	"r_user_roles_id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "r_user_roles_r_user_roles_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" bigint NOT NULL,
	"role_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone,
	"updated_by" bigint
);
--> statement-breakpoint
CREATE TABLE "m_products" (
	"m_products_id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m_products_m_products_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"code" varchar(50) NOT NULL,
	"name" varchar(150) NOT NULL,
	"brand" varchar(100) NOT NULL,
	"category" varchar(100) NOT NULL,
	"unit" varchar(30) NOT NULL,
	"description" text,
	"price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"stock" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone,
	"updated_by" bigint,
	CONSTRAINT "ck_products_price" CHECK ("m_products"."price" >= 0),
	CONSTRAINT "ck_products_stock" CHECK ("m_products"."stock" >= 0)
);
--> statement-breakpoint
CREATE TABLE "m_roles" (
	"m_roles_id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m_roles_m_roles_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"code" varchar(50) NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_super_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone,
	"updated_by" bigint
);
--> statement-breakpoint
CREATE TABLE "m_user_sessions" (
	"m_user_sessions_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" bigint NOT NULL,
	"family_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"refresh_token_hash" text NOT NULL,
	"remember" boolean DEFAULT false NOT NULL,
	"user_agent" text,
	"ip_address" "inet",
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"replaced_by_session_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "m_users" (
	"m_users_id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m_users_m_users_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" varchar(100) NOT NULL,
	"username" varchar(50) NOT NULL,
	"email" varchar(150),
	"phone" varchar(30),
	"address" text,
	"password_hash" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"password_changed_at" timestamp with time zone,
	"failed_login_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone,
	"updated_by" bigint
);
--> statement-breakpoint
ALTER TABLE "m_menus" ADD CONSTRAINT "m_menus_parent_id_m_menus_m_menus_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."m_menus"("m_menus_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_menus" ADD CONSTRAINT "m_menus_permission_id_m_permissions_m_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."m_permissions"("m_permissions_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_menus" ADD CONSTRAINT "m_menus_created_by_m_users_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_menus" ADD CONSTRAINT "m_menus_updated_by_m_users_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_permissions" ADD CONSTRAINT "m_permissions_created_by_m_users_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_permissions" ADD CONSTRAINT "m_permissions_updated_by_m_users_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_role_permissions" ADD CONSTRAINT "r_role_permissions_role_id_m_roles_m_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."m_roles"("m_roles_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_role_permissions" ADD CONSTRAINT "r_role_permissions_permission_id_m_permissions_m_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."m_permissions"("m_permissions_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_role_permissions" ADD CONSTRAINT "r_role_permissions_created_by_m_users_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_role_permissions" ADD CONSTRAINT "r_role_permissions_updated_by_m_users_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_permissions" ADD CONSTRAINT "r_user_permissions_user_id_m_users_m_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."m_users"("m_users_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_permissions" ADD CONSTRAINT "r_user_permissions_permission_id_m_permissions_m_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."m_permissions"("m_permissions_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_permissions" ADD CONSTRAINT "r_user_permissions_created_by_m_users_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_permissions" ADD CONSTRAINT "r_user_permissions_updated_by_m_users_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_roles" ADD CONSTRAINT "r_user_roles_user_id_m_users_m_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."m_users"("m_users_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_roles" ADD CONSTRAINT "r_user_roles_role_id_m_roles_m_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."m_roles"("m_roles_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_roles" ADD CONSTRAINT "r_user_roles_created_by_m_users_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_roles" ADD CONSTRAINT "r_user_roles_updated_by_m_users_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_products" ADD CONSTRAINT "m_products_created_by_m_users_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_products" ADD CONSTRAINT "m_products_updated_by_m_users_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_roles" ADD CONSTRAINT "m_roles_created_by_m_users_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_roles" ADD CONSTRAINT "m_roles_updated_by_m_users_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_user_sessions" ADD CONSTRAINT "m_user_sessions_user_id_m_users_m_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."m_users"("m_users_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_users" ADD CONSTRAINT "m_users_created_by_m_users_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_users" ADD CONSTRAINT "m_users_updated_by_m_users_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("m_users_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_menus_code" ON "m_menus" USING btree ("code");--> statement-breakpoint
CREATE INDEX "ix_menus_parent_sort" ON "m_menus" USING btree ("parent_id","sort_order");--> statement-breakpoint
CREATE INDEX "ix_menus_permission" ON "m_menus" USING btree ("permission_id");--> statement-breakpoint
CREATE INDEX "ix_menus_created_by" ON "m_menus" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_menus_updated_by" ON "m_menus" USING btree ("updated_by");--> statement-breakpoint
CREATE INDEX "ix_menus_code_trgm" ON "m_menus" USING gin ("code" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "ix_menus_name_trgm" ON "m_menus" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "ux_permissions_code" ON "m_permissions" USING btree ("code");--> statement-breakpoint
CREATE INDEX "ix_permissions_group" ON "m_permissions" USING btree ("group_name");--> statement-breakpoint
CREATE INDEX "ix_permissions_active" ON "m_permissions" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "ix_permissions_created_by" ON "m_permissions" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_permissions_updated_by" ON "m_permissions" USING btree ("updated_by");--> statement-breakpoint
CREATE INDEX "ix_permissions_code_trgm" ON "m_permissions" USING gin ("code" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "ix_permissions_name_trgm" ON "m_permissions" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "ix_permissions_group_trgm" ON "m_permissions" USING gin ("group_name" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "ux_role_permissions_role_permission" ON "r_role_permissions" USING btree ("role_id","permission_id");--> statement-breakpoint
CREATE INDEX "ix_role_permissions_permission" ON "r_role_permissions" USING btree ("permission_id");--> statement-breakpoint
CREATE INDEX "ix_role_permissions_created_by" ON "r_role_permissions" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_role_permissions_updated_by" ON "r_role_permissions" USING btree ("updated_by");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_user_permissions_user_permission" ON "r_user_permissions" USING btree ("user_id","permission_id");--> statement-breakpoint
CREATE INDEX "ix_user_permissions_permission" ON "r_user_permissions" USING btree ("permission_id");--> statement-breakpoint
CREATE INDEX "ix_user_permissions_created_by" ON "r_user_permissions" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_user_permissions_updated_by" ON "r_user_permissions" USING btree ("updated_by");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_user_roles_user_role" ON "r_user_roles" USING btree ("user_id","role_id");--> statement-breakpoint
CREATE INDEX "ix_user_roles_role" ON "r_user_roles" USING btree ("role_id");--> statement-breakpoint
CREATE INDEX "ix_user_roles_created_by" ON "r_user_roles" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_user_roles_updated_by" ON "r_user_roles" USING btree ("updated_by");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_products_code" ON "m_products" USING btree (lower("code"));--> statement-breakpoint
CREATE INDEX "ix_products_category" ON "m_products" USING btree ("category");--> statement-breakpoint
CREATE INDEX "ix_products_created_by" ON "m_products" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_products_updated_by" ON "m_products" USING btree ("updated_by");--> statement-breakpoint
CREATE INDEX "ix_products_code_trgm" ON "m_products" USING gin ("code" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "ix_products_name_trgm" ON "m_products" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "ix_products_brand_trgm" ON "m_products" USING gin ("brand" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "ix_products_category_trgm" ON "m_products" USING gin ("category" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "ux_roles_code" ON "m_roles" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_roles_single_super_admin" ON "m_roles" USING btree ("is_super_admin") WHERE "m_roles"."is_super_admin" = true;--> statement-breakpoint
CREATE INDEX "ix_roles_active" ON "m_roles" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "ix_roles_created_by" ON "m_roles" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_roles_updated_by" ON "m_roles" USING btree ("updated_by");--> statement-breakpoint
CREATE INDEX "ix_roles_code_trgm" ON "m_roles" USING gin ("code" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "ix_roles_name_trgm" ON "m_roles" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "ux_sessions_refresh_hash" ON "m_user_sessions" USING btree ("refresh_token_hash");--> statement-breakpoint
CREATE INDEX "ix_sessions_user" ON "m_user_sessions" USING btree ("user_id") WHERE "m_user_sessions"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "ix_sessions_family" ON "m_user_sessions" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "ix_sessions_expires" ON "m_user_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_users_username" ON "m_users" USING btree (lower("username"));--> statement-breakpoint
CREATE UNIQUE INDEX "ux_users_email" ON "m_users" USING btree (lower("email")) WHERE "m_users"."email" is not null;--> statement-breakpoint
CREATE INDEX "ix_users_active" ON "m_users" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "ix_users_created_by" ON "m_users" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_users_updated_by" ON "m_users" USING btree ("updated_by");

CREATE INDEX "ix_users_name_trgm" ON "m_users" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "ix_users_username_trgm" ON "m_users" USING gin ("username" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "ix_users_email_trgm" ON "m_users" USING gin ("email" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "ix_users_phone_trgm" ON "m_users" USING gin ("phone" gin_trgm_ops);
--> statement-breakpoint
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

