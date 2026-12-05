/**
 * Development and test helpers: run PostgreSQL from prebuilt binaries and apply
 * the Drizzle schema, so working locally needs no system database install.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import EmbeddedPostgres from "embedded-postgres";

const DATABASE_NAME = "shezil";
const CREDENTIALS = { user: "postgres", password: "postgres" };

export type LocalPostgres = {
  url: string;
  stop: () => Promise<void>;
};

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") resolve(address.port);
        else reject(new Error("Could not allocate a local port for PostgreSQL."));
      });
    });
  });
}

/**
 * Starts PostgreSQL in `dataDir`. A persistent server keeps its data between
 * runs; a non-persistent one deletes `dataDir` when stopped.
 */
export async function startLocalPostgres(options: {
  dataDir: string;
  persistent: boolean;
  port?: number;
}): Promise<LocalPostgres> {
  const port = options.port ?? (await findFreePort());
  const isNew = !existsSync(options.dataDir);
  const server = new EmbeddedPostgres({
    ...CREDENTIALS,
    databaseDir: options.dataDir,
    port,
    persistent: options.persistent,
    // pnpm skips the binary package's install script, which normally restores these links.
    autoRehydrateSymlinks: true,
    onLog: () => undefined,
  });

  try {
    if (isNew) await server.initialise();
    await server.start();
    if (isNew) await server.createDatabase(DATABASE_NAME);
  } catch (error) {
    // embedded-postgres rejects without a reason when the server process fails to start.
    throw new Error(
      `PostgreSQL did not start in ${options.dataDir}. If an earlier run was killed, its server ` +
        "may still be running there; stop it and try again.",
      { cause: error },
    );
  }

  return {
    url: `postgres://${CREDENTIALS.user}:${CREDENTIALS.password}@127.0.0.1:${port}/${DATABASE_NAME}`,
    stop: () => server.stop(),
  };
}

/**
 * Brings the database at `url` in line with the Drizzle schema using the
 * drizzle-kit CLI. Changes that would delete data need confirming in a
 * terminal, so they fail here; review them with `pnpm --filter @workspace/db run push`.
 */
export async function applySchema(url: string): Promise<void> {
  // drizzle-kit's programmatic pushSchema drops query parameters when
  // introspecting composite primary keys (0.31.x), so run the CLI instead.
  const drizzleKitDir = path.dirname(createRequire(import.meta.url).resolve("drizzle-kit"));
  const output = await promisify(execFile)(
    process.execPath,
    [path.join(drizzleKitDir, "bin.cjs"), "push", "--config", "drizzle.config.ts"],
    { cwd: path.resolve(import.meta.dirname, ".."), env: { ...process.env, DATABASE_URL: url } },
  ).then(
    ({ stdout, stderr }) => `${stdout}${stderr}`,
    (error: { stdout?: string; stderr?: string; message: string }) =>
      `${error.stdout ?? ""}${error.stderr ?? ""}` || error.message,
  );
  // Without a terminal to confirm data loss, drizzle-kit exits successfully
  // having pushed nothing, so only its explicit outcomes count as success.
  if (!/Changes applied|No changes detected/.test(output)) {
    throw new Error(
      "Could not apply the database schema. If it needs changes that delete data, review them with " +
        `\`pnpm --filter @workspace/db run push\`.\n${output.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")}`,
    );
  }
}
