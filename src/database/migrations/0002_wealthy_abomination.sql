ALTER TABLE "m_menus" DROP CONSTRAINT "m_menus_parent_id_m_menus_id_fk";
--> statement-breakpoint
ALTER TABLE "m_menus" DROP CONSTRAINT "m_menus_permission_id_m_permissions_id_fk";
--> statement-breakpoint
ALTER TABLE "m_menus" ADD CONSTRAINT "m_menus_parent_id_m_menus_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."m_menus"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "m_menus" ADD CONSTRAINT "m_menus_permission_id_m_permissions_id_fk" FOREIGN KEY ("permission_id") REFERENCES "public"."m_permissions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_audit_logs_actor" ON "m_audit_logs" USING btree ("actor_user_id");--> statement-breakpoint
CREATE INDEX "ix_audit_logs_entity" ON "m_audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "ix_audit_logs_created" ON "m_audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ix_menus_created_by" ON "m_menus" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_menus_updated_by" ON "m_menus" USING btree ("updated_by");--> statement-breakpoint
CREATE INDEX "ix_permissions_created_by" ON "m_permissions" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_permissions_updated_by" ON "m_permissions" USING btree ("updated_by");--> statement-breakpoint
CREATE INDEX "ix_role_permissions_permission" ON "r_role_permissions" USING btree ("permission_id");--> statement-breakpoint
CREATE INDEX "ix_role_permissions_created_by" ON "r_role_permissions" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_user_permissions_permission" ON "r_user_permissions" USING btree ("permission_id");--> statement-breakpoint
CREATE INDEX "ix_user_permissions_created_by" ON "r_user_permissions" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_user_roles_role" ON "r_user_roles" USING btree ("role_id");--> statement-breakpoint
CREATE INDEX "ix_user_roles_created_by" ON "r_user_roles" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_products_created_by" ON "m_products" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_products_updated_by" ON "m_products" USING btree ("updated_by");--> statement-breakpoint
CREATE INDEX "ix_roles_created_by" ON "m_roles" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_roles_updated_by" ON "m_roles" USING btree ("updated_by");--> statement-breakpoint
CREATE INDEX "ix_users_created_by" ON "m_users" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "ix_users_updated_by" ON "m_users" USING btree ("updated_by");