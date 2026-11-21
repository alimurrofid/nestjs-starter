DROP VIEW IF EXISTS "v_user_effective_permissions";--> statement-breakpoint
ALTER TABLE "r_user_permissions" DROP COLUMN "is_allow_permission";