CREATE TABLE "business_opt_outs" (
	"place_id" text PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "shop_questions" ADD COLUMN "ai_answer" jsonb;--> statement-breakpoint
ALTER TABLE "shop_questions" ADD COLUMN "ai_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_questions" ADD COLUMN "ai_called_at" timestamp with time zone;