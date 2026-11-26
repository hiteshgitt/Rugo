CREATE TABLE "platform_controls" (
	"key" text PRIMARY KEY NOT NULL,
	"enabled" boolean NOT NULL,
	"daily_limit" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "privacy_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"state" text DEFAULT 'OPEN' NOT NULL,
	"reason" text,
	"identity_evidence_ref" text NOT NULL,
	"opened_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "privacy_requests_kind" CHECK ("privacy_requests"."kind" in ('access','correction','erasure')),
	CONSTRAINT "privacy_requests_state" CHECK (("privacy_requests"."state" = 'OPEN') = ("privacy_requests"."closed_at" is null))
);
--> statement-breakpoint
CREATE TABLE "task_costs" (
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "task_costs_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"minutes" integer NOT NULL,
	"evidence_ref" text NOT NULL,
	"recorded_by" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_costs_amount" CHECK ("task_costs"."amount_paise" >= 0 and "task_costs"."minutes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "worker_heartbeats" (
	"worker" text PRIMARY KEY NOT NULL,
	"seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_costs" ADD CONSTRAINT "task_costs_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "privacy_requests_one_open" ON "privacy_requests" USING btree ("customer_id","kind") WHERE "privacy_requests"."state" = 'OPEN';--> statement-breakpoint
CREATE INDEX "task_costs_request" ON "task_costs" USING btree ("request_id");