import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { DATABASE_ADMIN_URL, PYTHON, onlyThese } from "./env";

/** The only names this suite makes or drops; hopsnop and hopsnop_test can never match. */
export const E2E_DATABASE = /^hopsnop_e2e_[a-z0-9]+$/;

// Run with the backend's psycopg; the guard is repeated where the SQL runs.
const SCRIPT = String.raw`
import re, sys
import psycopg
from psycopg import sql

ours = re.compile(r"hopsnop_e2e_[a-z0-9]+")
action, admin_url, *names = sys.argv[1:]
with psycopg.connect(admin_url, autocommit=True) as db:
    if action == "stale":
        names = [n for (n,) in db.execute("SELECT datname FROM pg_database") if ours.fullmatch(n)]
    for name in names:
        if not ours.fullmatch(name):
            sys.exit(f"refused: {name!r} is not an e2e database")
        statement = "CREATE DATABASE {}" if action == "create" else "DROP DATABASE IF EXISTS {} WITH (FORCE)"
        db.execute(sql.SQL(statement).format(sql.Identifier(name)))
        print(name)
`;

type Action = "create" | "drop" | "stale";

/** Returns the names it created or dropped. */
export function database(action: Action, name?: string): string[] {
  if (name !== undefined && !E2E_DATABASE.test(name)) {
    throw new Error(`Refused: ${name} is not an e2e database.`);
  }
  const result = spawnSync(PYTHON, ["-c", SCRIPT, action, DATABASE_ADMIN_URL, ...(name ? [name] : [])], {
    cwd: tmpdir(),
    env: onlyThese({ PATH: process.env.PATH ?? "" }),
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`Database ${action} failed: ${result.stderr || result.error}`);
  }
  return result.stdout.split("\n").filter(Boolean);
}

/** The admin URL, pointed at one database, as SQLAlchemy names the driver. */
export function databaseUrl(name: string): string {
  const url = new URL(DATABASE_ADMIN_URL);
  url.pathname = `/${name}`;
  return url.toString().replace(/^postgresql:/, "postgresql+psycopg:");
}
