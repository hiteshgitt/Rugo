ALTER TABLE "customer_sign_in_codes" ADD COLUMN "method" text DEFAULT 'code' NOT NULL;--> statement-breakpoint
ALTER TABLE "customer_sign_in_codes" ADD COLUMN "proven_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customer_sign_in_codes" ADD CONSTRAINT "customer_sign_in_codes_method" CHECK ("customer_sign_in_codes"."method" in ('code', 'whatsapp'));