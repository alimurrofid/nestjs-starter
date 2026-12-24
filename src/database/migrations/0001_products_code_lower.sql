DROP INDEX "ux_products_code";--> statement-breakpoint
CREATE UNIQUE INDEX "ux_products_code" ON "m_products" USING btree (lower("code"));