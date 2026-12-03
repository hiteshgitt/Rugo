CREATE TABLE "shop_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"place_id" text NOT NULL,
	"shop" text NOT NULL,
	"question" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"answer" text,
	"answered_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	CONSTRAINT "shop_questions_status" CHECK ("shop_questions"."status" in ('open','answered','unreachable')),
	CONSTRAINT "shop_questions_lengths" CHECK (length("shop_questions"."question") <= 300 and length("shop_questions"."shop") <= 120 and length(coalesce("shop_questions"."answer", '')) <= 1000),
	CONSTRAINT "shop_questions_answered" CHECK ("shop_questions"."status" = 'open' or "shop_questions"."answered_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "shop_questions" ADD CONSTRAINT "shop_questions_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_questions" ADD CONSTRAINT "shop_questions_answered_by_staff_users_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shop_questions_conversation" ON "shop_questions" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "shop_questions_open" ON "shop_questions" USING btree ("status","created_at");