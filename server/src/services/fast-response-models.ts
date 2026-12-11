import { models as anthropic } from "@cockpit-orchestrator/adapter-claude-local";
import { models as openai } from "@cockpit-orchestrator/adapter-codex-local";
import { models as google } from "@cockpit-orchestrator/adapter-gemini-local";
import { models as xai } from "@cockpit-orchestrator/adapter-grok-local";
import type { AiConnectionMetadata } from "@cockpit-orchestrator/shared";

/** Catalogs follow the saved API connection, never the host CLI's credentials or environment. */
export function fastResponseCatalogModels(connection: Pick<AiConnectionMetadata, "provider" | "routing">) {
  if (connection.routing) return connection.routing.models ?? [];
  return { anthropic, openai, google, xai, openrouter: [], github: [] }[connection.provider];
}
