ALTER TABLE "customer_sessions" ADD COLUMN "push_token" text;--> statement-breakpoint
ALTER TABLE "customer_sessions" ADD COLUMN "pushed_until" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "customer_sessions_push" ON "customer_sessions" USING btree ("push_token") WHERE "customer_sessions"."push_token" is not null;