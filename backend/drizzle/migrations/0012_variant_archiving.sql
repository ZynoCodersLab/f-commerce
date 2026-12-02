ALTER TABLE "product_variants" ALTER COLUMN "position" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "order_items_variant_idx" ON "order_items" USING btree ("variant_id") WHERE "order_items"."variant_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_set_aside_archived" CHECK ("product_variants"."position" IS NOT NULL OR "product_variants"."archived_at" IS NOT NULL);