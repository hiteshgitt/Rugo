CREATE TRIGGER booking_events_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON booking_events
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
CREATE TRIGGER execution_charges_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON execution_charges
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
CREATE TRIGGER payment_events_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON payment_events
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
CREATE TRIGGER provider_quotes_immutable BEFORE UPDATE OR TRUNCATE ON provider_quotes
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
