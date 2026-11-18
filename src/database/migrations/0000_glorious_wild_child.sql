CREATE TABLE "m_audit_logs" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m_audit_logs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"actor_user_id" bigint,
	"action" varchar(100) NOT NULL,
	"entity_type" varchar(100) NOT NULL,
	"entity_id" varchar(100),
	"before" jsonb,
	"after" jsonb,
	"ip_address" "inet",
	"user_agent" text,
	"request_id" varchar(100),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "m_menus" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m_menus_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"code" varchar(50) NOT NULL,
	"name" varchar(100) NOT NULL,
	"url" varchar(255),
	"icon" varchar(50),
	"parent_id" bigint,
	"permission_id" bigint,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" bigint,
	CONSTRAINT "ck_menus_url" CHECK ("m_menus"."url" is null or "m_menus"."url" like '/%'),
	CONSTRAINT "ck_menus_not_self_parent" CHECK ("m_menus"."parent_id" is null or "m_menus"."parent_id" <> "m_menus"."id")
);
--> statement-breakpoint
CREATE TABLE "m_permissions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m_permissions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"code" varchar(100) NOT NULL,
	"name" varchar(150) NOT NULL,
	"group_name" varchar(100),
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" bigint
);
--> statement-breakpoint
CREATE TABLE "r_role_permissions" (
	"role_id" bigint NOT NULL,
	"permission_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	CONSTRAINT "r_role_permissions_role_id_permission_id_pk" PRIMARY KEY("role_id","permission_id")
);
--> statement-breakpoint
CREATE TABLE "r_user_permissions" (
	"user_id" bigint NOT NULL,
	"permission_id" bigint NOT NULL,
	"is_allow_permission" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	CONSTRAINT "r_user_permissions_user_id_permission_id_pk" PRIMARY KEY("user_id","permission_id")
);
--> statement-breakpoint
CREATE TABLE "r_user_roles" (
	"user_id" bigint NOT NULL,
	"role_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	CONSTRAINT "r_user_roles_user_id_role_id_pk" PRIMARY KEY("user_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "m_products" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m_products_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"code" varchar(50) NOT NULL,
	"name" varchar(150) NOT NULL,
	"brand" varchar(100),
	"category" varchar(100),
	"unit" varchar(30),
	"description" text,
	"price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"stock" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" bigint,
	CONSTRAINT "ck_products_price" CHECK ("m_products"."price" >= 0),
	CONSTRAINT "ck_products_stock" CHECK ("m_products"."stock" >= 0)
);
--> statement-breakpoint
CREATE TABLE "m_roles" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m_roles_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"code" varchar(50) NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_super_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" bigint
);
--> statement-breakpoint
CREATE TABLE "m_user_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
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
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "m_users_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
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
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" bigint
);
--> statement-breakpoint
ALTER TABLE "m_audit_logs" ADD CONSTRAINT "m_audit_logs_actor_user_id_m_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_menus" ADD CONSTRAINT "m_menus_parent_id_m_menus_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."m_menus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_menus" ADD CONSTRAINT "m_menus_permission_id_m_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."m_permissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_menus" ADD CONSTRAINT "m_menus_created_by_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_menus" ADD CONSTRAINT "m_menus_updated_by_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_permissions" ADD CONSTRAINT "m_permissions_created_by_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_permissions" ADD CONSTRAINT "m_permissions_updated_by_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_role_permissions" ADD CONSTRAINT "r_role_permissions_role_id_m_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."m_roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_role_permissions" ADD CONSTRAINT "r_role_permissions_permission_id_m_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."m_permissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_role_permissions" ADD CONSTRAINT "r_role_permissions_created_by_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_permissions" ADD CONSTRAINT "r_user_permissions_user_id_m_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."m_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_permissions" ADD CONSTRAINT "r_user_permissions_permission_id_m_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."m_permissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_permissions" ADD CONSTRAINT "r_user_permissions_created_by_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_roles" ADD CONSTRAINT "r_user_roles_user_id_m_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."m_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_roles" ADD CONSTRAINT "r_user_roles_role_id_m_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."m_roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_roles" ADD CONSTRAINT "r_user_roles_created_by_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_products" ADD CONSTRAINT "m_products_created_by_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_products" ADD CONSTRAINT "m_products_updated_by_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_roles" ADD CONSTRAINT "m_roles_created_by_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_roles" ADD CONSTRAINT "m_roles_updated_by_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_user_sessions" ADD CONSTRAINT "m_user_sessions_user_id_m_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."m_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_users" ADD CONSTRAINT "m_users_created_by_m_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_users" ADD CONSTRAINT "m_users_updated_by_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_menus_code" ON "m_menus" USING btree ("code");--> statement-breakpoint
CREATE INDEX "ix_menus_parent_sort" ON "m_menus" USING btree ("parent_id","sort_order");--> statement-breakpoint
CREATE INDEX "ix_menus_permission" ON "m_menus" USING btree ("permission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_permissions_code" ON "m_permissions" USING btree ("code");--> statement-breakpoint
CREATE INDEX "ix_permissions_group" ON "m_permissions" USING btree ("group_name");--> statement-breakpoint
CREATE INDEX "ix_permissions_active" ON "m_permissions" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_products_code" ON "m_products" USING btree ("code");--> statement-breakpoint
CREATE INDEX "ix_products_category" ON "m_products" USING btree ("category");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_roles_code" ON "m_roles" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_roles_single_super_admin" ON "m_roles" USING btree ("is_super_admin") WHERE "m_roles"."is_super_admin" = true;--> statement-breakpoint
CREATE INDEX "ix_roles_active" ON "m_roles" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_sessions_refresh_hash" ON "m_user_sessions" USING btree ("refresh_token_hash");--> statement-breakpoint
CREATE INDEX "ix_sessions_user" ON "m_user_sessions" USING btree ("user_id") WHERE "m_user_sessions"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "ix_sessions_family" ON "m_user_sessions" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "ix_sessions_expires" ON "m_user_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_users_username" ON "m_users" USING btree (lower("username"));--> statement-breakpoint
CREATE UNIQUE INDEX "ux_users_email" ON "m_users" USING btree (lower("email")) WHERE "m_users"."email" is not null;--> statement-breakpoint
CREATE INDEX "ix_users_active" ON "m_users" USING btree ("is_active");