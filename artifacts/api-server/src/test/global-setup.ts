import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { applySchema, startLocalPostgres } from "@workspace/db/local";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/** Starts a throwaway PostgreSQL server with the current schema for the test run. */
export default async function setup(project: TestProject) {
  const postgres = await startLocalPostgres({
    dataDir: path.join(tmpdir(), `shezil-api-test-${randomUUID()}`),
    persistent: false,
  });
  await applySchema(postgres.url);
  project.provide("databaseUrl", postgres.url);
  return postgres.stop;
}
