// The former account remains the default for unmarked clusters and rollback.
export function embeddedPostgresAccount(): "paperclip" | "orchestrator" {
  const account = process.env.ORCHESTRATOR_DATABASE_ACCOUNT ?? "paperclip";
  if (account !== "paperclip" && account !== "orchestrator") {
    throw new Error("Invalid Orchestrator embedded PostgreSQL account.");
  }
  return account;
}

export function embeddedPostgresUrl(port: number, database: "postgres" | "paperclip" | "orchestrator" = embeddedPostgresAccount()): string {
  const account = embeddedPostgresAccount();
  return `postgres://${account}:${account}@127.0.0.1:${port}/${database}`;
}
