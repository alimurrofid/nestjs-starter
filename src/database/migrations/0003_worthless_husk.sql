ALTER TABLE "m_audit_logs" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "m_audit_logs" CASCADE;--> statement-breakpoint
ALTER TABLE "r_role_permissions" DROP CONSTRAINT "r_role_permissions_role_id_permission_id_pk";--> statement-breakpoint
ALTER TABLE "r_user_permissions" DROP CONSTRAINT "r_user_permissions_user_id_permission_id_pk";--> statement-breakpoint
ALTER TABLE "r_user_roles" DROP CONSTRAINT "r_user_roles_user_id_role_id_pk";--> statement-breakpoint
ALTER TABLE "r_role_permissions" ADD COLUMN "id" bigint PRIMARY KEY NOT NULL GENERATED ALWAYS AS IDENTITY (sequence name "r_role_permissions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);--> statement-breakpoint
ALTER TABLE "r_role_permissions" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "r_role_permissions" ADD COLUMN "updated_by" bigint;--> statement-breakpoint
ALTER TABLE "r_user_permissions" ADD COLUMN "id" bigint PRIMARY KEY NOT NULL GENERATED ALWAYS AS IDENTITY (sequence name "r_user_permissions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);--> statement-breakpoint
ALTER TABLE "r_user_permissions" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "r_user_permissions" ADD COLUMN "updated_by" bigint;--> statement-breakpoint
ALTER TABLE "r_user_roles" ADD COLUMN "id" bigint PRIMARY KEY NOT NULL GENERATED ALWAYS AS IDENTITY (sequence name "r_user_roles_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);--> statement-breakpoint
ALTER TABLE "r_user_roles" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "r_user_roles" ADD COLUMN "updated_by" bigint;--> statement-breakpoint
ALTER TABLE "r_role_permissions" ADD CONSTRAINT "r_role_permissions_updated_by_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_permissions" ADD CONSTRAINT "r_user_permissions_updated_by_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "r_user_roles" ADD CONSTRAINT "r_user_roles_updated_by_m_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."m_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_role_permissions_role_permission" ON "r_role_permissions" USING btree ("role_id","permission_id");--> statement-breakpoint
CREATE INDEX "ix_role_permissions_updated_by" ON "r_role_permissions" USING btree ("updated_by");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_user_permissions_user_permission" ON "r_user_permissions" USING btree ("user_id","permission_id");--> statement-breakpoint
CREATE INDEX "ix_user_permissions_updated_by" ON "r_user_permissions" USING btree ("updated_by");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_user_roles_user_role" ON "r_user_roles" USING btree ("user_id","role_id");--> statement-breakpoint
CREATE INDEX "ix_user_roles_updated_by" ON "r_user_roles" USING btree ("updated_by");