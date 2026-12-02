import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { database, databaseUrl } from "./database";
import { API_PORT, API_URL, BACKEND_DIR, FRONTEND_DIR, FRONTEND_URL, PYTHON, onlyThese } from "./env";

/**
 * A throwaway database and API for one run. The API starts in an empty folder with
 * only the variables below: no .env is in reach, and without RESEND_API_KEY it only
 * logs its emails, which is where the tests read their links.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  assertBuiltForThisSuite();
  await assertPortFree();
  for (const name of database("stale")) {
    console.log(`Dropped a database left by an interrupted run: ${name}`);
  }

  const name = `hopsnop_e2e_${randomBytes(6).toString("hex")}`;
  const work = mkdtempSync(join(tmpdir(), "hopsnop-e2e-"));
  const log = join(work, "api.log");
  const env = onlyThese({
    PATH: process.env.PATH ?? "",
    PYTHONPATH: BACKEND_DIR,
    ENVIRONMENT: "development",
    DATABASE_URL: databaseUrl(name),
    FRONTEND_URL,
    IMAGE_STORAGE_PATH: join(work, "media"),
    // Every request comes from 127.0.0.1; per-account limits stay as they are.
    REGISTRATIONS_PER_IP: "1000",
    TOKEN_REDEMPTIONS_PER_IP: "1000",
  });

  let api: ChildProcess | undefined;
  async function teardown() {
    if (api && api.exitCode === null) {
      const exited = new Promise((done) => api!.once("exit", done));
      api.kill("SIGTERM");
      await Promise.race([exited, new Promise((done) => setTimeout(done, 10_000))]);
      if (api.exitCode === null) api.kill("SIGKILL");
    }
    database("drop", name);
    // Kept with the report, for a failure.
    if (existsSync(log)) {
      mkdirSync(join(FRONTEND_DIR, "test-results"), { recursive: true });
      copyFileSync(log, join(FRONTEND_DIR, "test-results", "api.log"));
    }
    rmSync(work, { recursive: true, force: true });
  }

  database("create", name);
  try {
    const migrated = spawnSync(
      PYTHON,
      ["-m", "alembic", "-c", join(BACKEND_DIR, "alembic.ini"), "upgrade", "head"],
      { cwd: work, env, encoding: "utf8" },
    );
    if (migrated.status !== 0) throw new Error(`Migrations failed:\n${migrated.stderr}`);

    const output = openSync(log, "a");
    const started = spawn(
      PYTHON,
      ["-m", "uvicorn", "app.main:app", "--app-dir", BACKEND_DIR, "--host", "127.0.0.1", "--port", String(API_PORT), "--no-access-log"],
      { cwd: work, env, stdio: ["ignore", output, output] },
    );
    api = started;
    await waitForApi(started, log);
  } catch (error) {
    await teardown();
    throw error;
  }

  process.env.E2E_API_LOG = log;
  return teardown;
}

async function waitForApi(api: ChildProcess, log: string) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (api.exitCode !== null) throw new Error(`The API stopped:\n${readFileSync(log, "utf8")}`);
    try {
      if ((await fetch(`${API_URL}/health`)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`The API did not start:\n${readFileSync(log, "utf8")}`);
}

async function assertPortFree() {
  try {
    await fetch(`${API_URL}/health`);
  } catch {
    return;
  }
  throw new Error(`Something already answers on ${API_URL}; stop it first.`);
}

/** NEXT_PUBLIC_API_URL is built into the pages: an ordinary build talks to another API. */
function assertBuiltForThisSuite() {
  const chunks = join(FRONTEND_DIR, ".next", "static", "chunks");
  const built =
    existsSync(chunks) &&
    readdirSync(chunks, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".js"))
      .some((file) => readFileSync(join(chunks, file), "utf8").includes(API_URL));
  if (!built) {
    throw new Error(`.next/ isn't built for ${API_URL}. Run npm run e2e, which builds it first.`);
  }
}
