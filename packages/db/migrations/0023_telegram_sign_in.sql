ALTER TABLE "customer_sign_in_codes" DROP CONSTRAINT "customer_sign_in_codes_method";--> statement-breakpoint
ALTER TABLE "customer_sign_in_codes" ADD COLUMN "channel_ref" text;--> statement-breakpoint
CREATE INDEX "customer_sign_in_codes_channel_ref" ON "customer_sign_in_codes" USING btree ("channel_ref");--> statement-breakpoint
ALTER TABLE "customer_sign_in_codes" ADD CONSTRAINT "customer_sign_in_codes_method" CHECK ("customer_sign_in_codes"."method" in ('code', 'whatsapp', 'telegram'));