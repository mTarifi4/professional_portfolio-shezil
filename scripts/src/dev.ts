/**
 * Runs Shezil locally: PostgreSQL, the API server, and the web app.
 *
 *   pnpm dev                  Vite dev server with hot reload
 *   pnpm preview              production build (needed for offline/service-worker behaviour)
 *   pnpm preview --ephemeral  ...with a throwaway database, as the end-to-end tests use
 *
 * Settings come from the environment or a root `.env` file. Without
 * DATABASE_URL a local PostgreSQL is started in `.dev/`; without VAPID keys a
 * pair is generated once and kept in `.dev/vapid.json`.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { applySchema, startLocalPostgres, type LocalPostgres } from "@workspace/db/local";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const DEV_DIR = path.join(ROOT, ".dev");
const VAPID_FILE = path.join(DEV_DIR, "vapid.json");

type VapidKeys = { publicKey: string; privateKey: string };

const args = new Set(process.argv.slice(2));
const preview = args.has("--preview");
const ephemeral = args.has("--ephemeral");

/** Generates a VAPID key pair in the raw base64url form Web Push expects. */
function generateVapidKeys(): VapidKeys {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pub = publicKey.export({ format: "jwk" });
  const priv = privateKey.export({ format: "jwk" });
  if (!pub.x || !pub.y || !priv.d) throw new Error("Could not export the generated VAPID key pair.");
  const uncompressedPoint = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(pub.x, "base64url"),
    Buffer.from(pub.y, "base64url"),
  ]);
  return { publicKey: uncompressedPoint.toString("base64url"), privateKey: priv.d };
}

function loadVapidKeys(): VapidKeys {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  }
  // Keys must stay stable: browsers subscribed with one key reject pushes signed by another.
  if (existsSync(VAPID_FILE)) return JSON.parse(readFileSync(VAPID_FILE, "utf8")) as VapidKeys;
  const keys = generateVapidKeys();
  writeFileSync(VAPID_FILE, `${JSON.stringify(keys, null, 2)}\n`, { mode: 0o600 });
  console.log(`[dev] Generated VAPID keys in ${path.relative(ROOT, VAPID_FILE)}`);
  return keys;
}

async function startDatabase(): Promise<{ url: string; local?: LocalPostgres }> {
  if (process.env.DATABASE_URL) return { url: process.env.DATABASE_URL };
  const local = await startLocalPostgres(
    ephemeral
      ? { dataDir: path.join(tmpdir(), `shezil-dev-${randomUUID()}`), persistent: false }
      : { dataDir: path.join(DEV_DIR, "postgres"), persistent: true },
  );
  console.log(`[dev] PostgreSQL running at ${local.url}${ephemeral ? " (throwaway)" : ""}`);
  return { url: local.url, local };
}

function pnpm(label: string, pnpmArgs: string[], env: NodeJS.ProcessEnv): ChildProcess {
  const pnpmPath = process.env.npm_execpath;
  if (!pnpmPath) throw new Error("Run this through pnpm, e.g. `pnpm dev`.");
  // Each child leads its own process group so stopping it also stops what pnpm started.
  const child = spawn(process.execPath, [pnpmPath, ...pnpmArgs], {
    cwd: ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on("line", (line) => console.log(`[${label}] ${line}`));
  }
  return child;
}

function stop(child: ChildProcess) {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  else process.kill(-child.pid, "SIGTERM");
}

function exitCode(child: ChildProcess): Promise<number> {
  return new Promise((resolve) => child.once("exit", (code) => resolve(code ?? 1)));
}

async function main() {
  if (existsSync(path.join(ROOT, ".env"))) process.loadEnvFile(path.join(ROOT, ".env"));
  mkdirSync(DEV_DIR, { recursive: true });

  const apiPort = process.env.API_PORT ?? "8080";
  const webPort = process.env.WEB_PORT ?? "5173";
  const children: ChildProcess[] = [];
  let database: Awaited<ReturnType<typeof startDatabase>> | undefined;

  let shuttingDown = false;
  const shutdown = async (code: number) => {
    if (shuttingDown) return;
    shuttingDown = true;
    children.forEach(stop);
    await database?.local?.stop();
    process.exit(code);
  };
  process.on("SIGINT", () => void shutdown(0));
  process.on("SIGTERM", () => void shutdown(0));

  try {
    const vapid = loadVapidKeys();
    database = await startDatabase();
    await applySchema(database.url);

    const apiEnv = {
      ...process.env,
      PORT: apiPort,
      DATABASE_URL: database.url,
      VAPID_PUBLIC_KEY: vapid.publicKey,
      VAPID_PRIVATE_KEY: vapid.privateKey,
      VAPID_SUBJECT: process.env.VAPID_SUBJECT ?? "mailto:dev@shezil.local",
    };
    const webEnv = { ...process.env, PORT: webPort, BASE_PATH: "/", API_PORT: apiPort };

    if (preview) {
      const build = pnpm("build", ["--filter", "@workspace/shezil", "run", "build"], webEnv);
      children.push(build);
      const buildCode = await exitCode(build);
      children.pop();
      if (buildCode !== 0) throw new Error(`Web build failed with exit code ${buildCode}.`);
    }
    children.push(
      pnpm("api", ["--filter", "@workspace/api-server", "run", "dev"], apiEnv),
      pnpm("web", ["--filter", "@workspace/shezil", "run", preview ? "serve" : "dev"], webEnv),
    );
    console.log(`[dev] Shezil will be at http://localhost:${webPort} (API on port ${apiPort})`);

    const code = await Promise.race(children.map(exitCode));
    console.error(`[dev] A process exited with code ${code}; stopping.`);
    await shutdown(code || 1);
  } catch (error) {
    console.error(`[dev] ${error instanceof Error ? error.message : String(error)}`);
    await shutdown(1);
  }
}

void main();
