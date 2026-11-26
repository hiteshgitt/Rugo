CREATE TABLE "approval_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"approved_quote_id" uuid,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "approval_links_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "booking_events" (
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "booking_events_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"type" text NOT NULL,
	"actor_id" text NOT NULL,
	"attempt_id" uuid,
	"evidence_ref" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bookings" (
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "bookings_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"quote_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"approval_id" uuid NOT NULL,
	"state" text DEFAULT 'PENDING' NOT NULL,
	"simulated" boolean NOT NULL,
	"appointment_start" timestamp with time zone,
	"appointment_end" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookings_approval_id_unique" UNIQUE("approval_id"),
	CONSTRAINT "bookings_state" CHECK ("bookings"."state" in ('PENDING','CONFIRMED','DECLINED','CANCEL_REQUESTED','CANCELLED','COMPLETED','NOT_DELIVERED')),
	CONSTRAINT "bookings_window" CHECK ("bookings"."state" not in ('CONFIRMED','COMPLETED') or ("bookings"."appointment_start" is not null and "bookings"."appointment_end" > "bookings"."appointment_start"))
);
--> statement-breakpoint
CREATE TABLE "execution_charges" (
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "execution_charges_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"request_id" uuid NOT NULL,
	"approval_id" uuid,
	"reverses_id" uuid,
	"amount_paise" integer NOT NULL,
	"reason" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "execution_charges_approval_id_unique" UNIQUE("approval_id"),
	CONSTRAINT "execution_charges_reverses_id_unique" UNIQUE("reverses_id"),
	CONSTRAINT "execution_charges_amount" CHECK ("execution_charges"."amount_paise" > 0),
	CONSTRAINT "execution_charges_kind" CHECK (("execution_charges"."kind" = 'charge' and "execution_charges"."approval_id" is not null and "execution_charges"."reverses_id" is null) or ("execution_charges"."kind" = 'reversal' and "execution_charges"."approval_id" is null and "execution_charges"."reverses_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"rating" integer,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feedback_request_id_unique" UNIQUE("request_id"),
	CONSTRAINT "feedback_rating" CHECK ("feedback"."rating" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "payment_events_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"event_id" text NOT NULL,
	"kind" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"result" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"charge_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_ref" text,
	"amount_paise" integer NOT NULL,
	"state" text DEFAULT 'CREATED' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_charge_id_unique" UNIQUE("charge_id"),
	CONSTRAINT "payments_state" CHECK ("payments"."state" in ('CREATED','LINK_ISSUED','PENDING','PAID','FAILED','EXPIRED','REFUNDED'))
);
--> statement-breakpoint
CREATE TABLE "provider_quotes" (
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "provider_quotes_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"scope_hash" text NOT NULL,
	"status" text NOT NULL,
	"simulated" boolean NOT NULL,
	"total_paise" integer NOT NULL,
	"tax_included" boolean NOT NULL,
	"includes" text NOT NULL,
	"availability" text NOT NULL,
	"warranty" text NOT NULL,
	"cancellation_terms" text NOT NULL,
	"payment_timing" text NOT NULL,
	"confirmer_role" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"recorded_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "provider_quotes_status" CHECK ("provider_quotes"."status" in ('active','withdrawn')),
	CONSTRAINT "provider_quotes_total" CHECK ("provider_quotes"."total_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"amount_paise" integer NOT NULL,
	"state" text DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refunds_state" CHECK ("refunds"."state" in ('PENDING','SUCCEEDED')),
	CONSTRAINT "refunds_amount" CHECK ("refunds"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "support_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"state" text DEFAULT 'OPEN' NOT NULL,
	"resolution" text,
	"opened_by" text NOT NULL,
	"resolved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "support_cases_state" CHECK (("support_cases"."state" = 'OPEN' and "support_cases"."resolution" is null) or ("support_cases"."state" = 'RESOLVED' and "support_cases"."resolution" is not null))
);
--> statement-breakpoint
ALTER TABLE "approvals" DROP CONSTRAINT "approvals_type";--> statement-breakpoint
ALTER TABLE "approvals" ADD COLUMN "quote_id" uuid;--> statement-breakpoint
ALTER TABLE "provider_contact_attempts" ADD COLUMN "purpose" text DEFAULT 'enquiry' NOT NULL;--> statement-breakpoint
ALTER TABLE "approval_links" ADD CONSTRAINT "approval_links_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval_links" ADD CONSTRAINT "approval_links_approved_quote_id_provider_quotes_id_fk" FOREIGN KEY ("approved_quote_id") REFERENCES "public"."provider_quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_events" ADD CONSTRAINT "booking_events_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_events" ADD CONSTRAINT "booking_events_attempt_id_provider_contact_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."provider_contact_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_quote_id_provider_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."provider_quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_charges" ADD CONSTRAINT "execution_charges_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_charges" ADD CONSTRAINT "execution_charges_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_charges" ADD CONSTRAINT "execution_charges_reverses_id_execution_charges_id_fk" FOREIGN KEY ("reverses_id") REFERENCES "public"."execution_charges"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_charge_id_execution_charges_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."execution_charges"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_quotes" ADD CONSTRAINT "provider_quotes_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_quotes" ADD CONSTRAINT "provider_quotes_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_quotes" ADD CONSTRAINT "provider_quotes_attempt_id_provider_contact_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."provider_contact_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_request_id_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "approval_links_live" ON "approval_links" USING btree ("request_id") WHERE "approval_links"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "booking_events_booking" ON "booking_events" USING btree ("booking_id","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_one_live" ON "bookings" USING btree ("request_id") WHERE "bookings"."state" in ('PENDING','CONFIRMED');--> statement-breakpoint
CREATE UNIQUE INDEX "payment_events_once" ON "payment_events" USING btree ("provider","event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_ref" ON "payments" USING btree ("provider","provider_ref");--> statement-breakpoint
CREATE INDEX "provider_quotes_request" ON "provider_quotes" USING btree ("request_id","seq");--> statement-breakpoint
CREATE INDEX "support_cases_request" ON "support_cases" USING btree ("request_id");--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_quote_id_provider_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."provider_quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_type" CHECK (("approvals"."type" = 'execution' and "approvals"."quote_id" is null) or ("approvals"."type" = 'purchase' and "approvals"."quote_id" is not null));--> statement-breakpoint
ALTER TABLE "provider_contact_attempts" ADD CONSTRAINT "contact_attempt_purpose" CHECK ("provider_contact_attempts"."purpose" in ('enquiry','cancel_booking'));