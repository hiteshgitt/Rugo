ALTER TABLE "shop_questions" ADD COLUMN "rating" text;--> statement-breakpoint
ALTER TABLE "shop_questions" ADD COLUMN "rated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop_questions" ADD CONSTRAINT "shop_questions_rating" CHECK ("shop_questions"."rating" is null or "shop_questions"."rating" in ('helpful','wrong'));