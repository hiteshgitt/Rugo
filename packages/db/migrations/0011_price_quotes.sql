CREATE TABLE "price_quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item" text NOT NULL,
	"price_paise" integer NOT NULL,
	"source" text NOT NULL,
	"seller" text NOT NULL,
	"place_id" text,
	"url" text,
	"shop_question_id" uuid,
	"pin_code" text,
	"note" text,
	"recorded_by" uuid,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_quotes_source" CHECK ("price_quotes"."source" in ('shop','online')),
	CONSTRAINT "price_quotes_price" CHECK ("price_quotes"."price_paise" between 100 and 1000000000),
	CONSTRAINT "price_quotes_lengths" CHECK (length("price_quotes"."item") <= 160 and length("price_quotes"."seller") <= 120 and length(coalesce("price_quotes"."note", '')) <= 200)
);
--> statement-breakpoint
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_shop_question_id_shop_questions_id_fk" FOREIGN KEY ("shop_question_id") REFERENCES "public"."shop_questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_quotes" ADD CONSTRAINT "price_quotes_recorded_by_staff_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "price_quotes_observed" ON "price_quotes" USING btree ("observed_at");