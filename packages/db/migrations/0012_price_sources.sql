CREATE TABLE "shop_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop" text NOT NULL,
	"area" text,
	"pin_code" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "shop_links_lengths" CHECK (length("shop_links"."shop") <= 120 and length(coalesce("shop_links"."area", '')) <= 80),
	CONSTRAINT "shop_links_pin" CHECK ("shop_links"."pin_code" ~ '^[1-9][0-9]{5}$')
);
--> statement-breakpoint
ALTER TABLE "price_quotes" DROP CONSTRAINT "price_quotes_source";--> statement-breakpoint
ALTER TABLE "price_quotes" ADD COLUMN "shop_link_id" uuid;--> statement-breakpoint
ALTER TABLE "price_quotes" ADD COLUMN "customer_id" uuid;--> statement-breakpoint
ALTER TABLE "shop_links" ADD CONSTRAINT "shop_links_created_by_staff_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shop_links_token" ON "shop_links" USING btree ("token_hash");--> statement-breakpoint
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_shop_link_id_shop_links_id_fk" FOREIGN KEY ("shop_link_id") REFERENCES "public"."shop_links"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "price_quotes_shop_link" ON "price_quotes" USING btree ("shop_link_id","observed_at");--> statement-breakpoint
CREATE INDEX "price_quotes_customer" ON "price_quotes" USING btree ("customer_id","observed_at");--> statement-breakpoint
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_source" CHECK ("price_quotes"."source" in ('shop','online','listed','bill'));