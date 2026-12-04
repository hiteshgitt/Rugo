ALTER TABLE "shop_links" ADD COLUMN "place_id" text;--> statement-breakpoint
ALTER TABLE "shop_links" ADD COLUMN "telegram_chat_id" text;--> statement-breakpoint
ALTER TABLE "shop_links" ADD COLUMN "telegram_code_hash" text;--> statement-breakpoint
ALTER TABLE "shop_questions" ADD COLUMN "answered_by_link" uuid;--> statement-breakpoint
ALTER TABLE "shop_questions" ADD COLUMN "shop_notified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_questions" ADD CONSTRAINT "shop_questions_answered_by_link_shop_links_id_fk" FOREIGN KEY ("answered_by_link") REFERENCES "public"."shop_links"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shop_links_place" ON "shop_links" USING btree ("place_id");