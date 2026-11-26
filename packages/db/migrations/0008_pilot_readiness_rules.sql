CREATE TRIGGER task_costs_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON task_costs
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
INSERT INTO platform_controls (key, enabled, daily_limit) VALUES
  ('intake', true, 10), ('provider_contact', true, null), ('purchase_approval', true, null),
  ('messaging', true, null), ('voice_agent', true, null);
