ALTER TABLE "feedback_exports" ALTER COLUMN "schema_version" SET DEFAULT 'orchestrator-feedback-envelope-v2';--> statement-breakpoint
ALTER TABLE "feedback_exports" ALTER COLUMN "bundle_version" SET DEFAULT 'orchestrator-feedback-bundle-v2';--> statement-breakpoint
ALTER TABLE "feedback_exports" ALTER COLUMN "payload_version" SET DEFAULT 'orchestrator-feedback-v1';