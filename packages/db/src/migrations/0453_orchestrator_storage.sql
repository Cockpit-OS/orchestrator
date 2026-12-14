ALTER TABLE "tool_connections" DROP CONSTRAINT "tool_connections_credential_source_check";
--> statement-breakpoint
ALTER TABLE "tool_connections" DROP CONSTRAINT "tool_connections_credential_source_one_of_check";
--> statement-breakpoint
ALTER TABLE "company_secrets" ALTER COLUMN "managed_mode" SET DEFAULT 'orchestrator_managed';
--> statement-breakpoint
ALTER TABLE "tool_connections" ALTER COLUMN "credential_source" SET DEFAULT 'orchestrator_vault';
--> statement-breakpoint
ALTER TABLE "user_secret_definitions" ALTER COLUMN "managed_mode" SET DEFAULT 'orchestrator_managed';
--> statement-breakpoint
ALTER TABLE "tool_connections" ADD CONSTRAINT "tool_connections_credential_source_check" CHECK ("tool_connections"."credential_source" in ('orchestrator_vault', 'vercel_connect'));
--> statement-breakpoint
ALTER TABLE "tool_connections" ADD CONSTRAINT "tool_connections_credential_source_one_of_check" CHECK ((
      ("tool_connections"."credential_source" = 'orchestrator_vault' and "tool_connections"."external_credential" is null)
      or
      ("tool_connections"."credential_source" = 'vercel_connect' and "tool_connections"."external_credential" is not null and jsonb_array_length("tool_connections"."credential_refs") = 0 and jsonb_array_length("tool_connections"."credential_secret_refs") = 0)
    ));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION orchestrator_notify_plugin_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM pg_notify('orchestrator_plugin_lifecycle', '');
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER orchestrator_skill_runtime_changed ON company_skills;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER orchestrator_skill_runtime_changed AFTER INSERT OR UPDATE OR DELETE ON company_skills
  DEFERRABLE INITIALLY IMMEDIATE
  FOR EACH ROW EXECUTE FUNCTION orchestrator_skill_runtime_changed();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION orchestrator_company_agent_runtimes_changed() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE column_name text; changed boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' AND TG_NARGS > 0 THEN
    FOREACH column_name IN ARRAY TG_ARGV LOOP
      IF to_jsonb(OLD)->column_name IS DISTINCT FROM to_jsonb(NEW)->column_name THEN changed := true; END IF;
    END LOOP;
    IF NOT changed THEN RETURN NEW; END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND (to_jsonb(OLD) - ARRAY['updated_at', 'created_at']) IS NOT DISTINCT FROM
    (to_jsonb(NEW) - ARRAY['updated_at', 'created_at']) THEN RETURN NEW; END IF;
  IF TG_OP <> 'INSERT' THEN PERFORM orchestrator_invalidate_company_agent_runtimes(OLD.company_id); END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id) THEN
    PERFORM orchestrator_invalidate_company_agent_runtimes(NEW.company_id);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION orchestrator_skill_pins_runtime_changed() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE company uuid;
BEGIN
  IF coalesce(OLD.experimental->'enableBetaSkills', 'false'::jsonb) IS DISTINCT FROM coalesce(NEW.experimental->'enableBetaSkills', 'false'::jsonb) THEN
    FOR company IN SELECT DISTINCT company_id FROM agents ORDER BY company_id LOOP
      PERFORM orchestrator_invalidate_company_agent_runtimes(company);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
