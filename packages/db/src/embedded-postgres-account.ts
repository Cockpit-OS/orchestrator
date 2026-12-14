export function embeddedPostgresAccount(): "orchestrator" {
  const account = process.env.ORCHESTRATOR_DATABASE_ACCOUNT ?? "orchestrator";
  if (account !== "orchestrator") {
    throw new Error("Invalid Orchestrator embedded PostgreSQL account.");
  }
  return account;
}

export function embeddedPostgresUrl(port: number, database: "postgres" | "orchestrator" = embeddedPostgresAccount()): string {
  const account = embeddedPostgresAccount();
  return `postgres://${account}:${account}@127.0.0.1:${port}/${database}`;
}
