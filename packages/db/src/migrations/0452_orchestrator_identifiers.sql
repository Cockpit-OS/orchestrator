DROP INDEX "heartbeat_runs_company_ctx_orchestrator_issue_created_idx";
--> statement-breakpoint
DROP INDEX "environments_managed_sandbox_idx";
--> statement-breakpoint
CREATE INDEX "heartbeat_runs_company_ctx_orchestrator_issue_created_idx" ON "heartbeat_runs" USING btree ("company_id",("context_snapshot" -> 'orchestratorIssue' ->> 'id'),"created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE UNIQUE INDEX "environments_managed_sandbox_idx" ON "environments" USING btree ("driver") WHERE "environments"."driver" = 'sandbox' AND ("environments"."metadata" ->> 'managedByOrchestrator')::boolean = true;
