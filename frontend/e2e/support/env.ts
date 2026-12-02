import { join, resolve } from "node:path";

// Not 3000 and 8000: a dev server there can keep running.
export const FRONTEND_PORT = 3100;
export const API_PORT = 8100;
export const FRONTEND_URL = `http://localhost:${FRONTEND_PORT}`;
export const API_URL = `http://localhost:${API_PORT}`;

export const FRONTEND_DIR = resolve(__dirname, "..", "..");
export const BACKEND_DIR = resolve(FRONTEND_DIR, "..", "backend");

/** The backend's interpreter: its packages run migrations, the API and the database helper. */
export const PYTHON = process.env.E2E_PYTHON ?? join(BACKEND_DIR, ".venv", "bin", "python");

/** A server's maintenance database, from which e2e databases are made and dropped. */
export const DATABASE_ADMIN_URL =
  process.env.E2E_DATABASE_ADMIN_URL ?? "postgresql://hopsnop:hopsnop@localhost:5433/postgres";

// 15+ characters, not common, and built from no username or email.
export const PASSWORD = "plum orchard lantern 4096";
export const NEW_PASSWORD = "quiet harbour compass 2731";

/** Exactly these variables for a child process; Next's types would demand NODE_ENV. */
export function onlyThese(variables: Record<string, string>): NodeJS.ProcessEnv {
  return variables as NodeJS.ProcessEnv;
}
