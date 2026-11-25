CREATE TRIGGER task_events_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON task_events
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
CREATE TRIGGER approvals_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON approvals
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
CREATE TRIGGER provider_contact_attempts_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON provider_contact_attempts
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
CREATE TRIGGER verification_events_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON verification_events
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
INSERT INTO capabilities (key, category, city, pin_prefix, enabled, allow_discovery, allow_contact, execution_fee_paise)
VALUES ('ac_repair.pune', 'ac_repair', 'Pune', '411', true, true, true, 0);
--> statement-breakpoint
INSERT INTO sources (key, name, kind, terms_ref, permitted_uses, enabled) VALUES
  ('provider_direct', 'Given directly by the provider', 'first_party', 'internal:provider-direct-v1', '{store,display,contact}', true),
  ('simulated', 'Simulated (not a real business)', 'simulated', 'internal:simulation', '{store,display,contact}', true);
