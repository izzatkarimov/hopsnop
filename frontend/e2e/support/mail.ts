import { readFileSync } from "node:fs";

/** The development email sender logs each link; the address is unique to its test. */
export async function verificationLink(email: string): Promise<string> {
  const log = process.env.E2E_API_LOG;
  if (!log) throw new Error("E2E_API_LOG is not set: the global setup didn't run.");
  const marker = `Email verification link for ${email}: `;
  for (let attempt = 0; attempt < 50; attempt++) {
    const line = readFileSync(log, "utf8")
      .split("\n")
      .findLast((text) => text.includes(marker));
    if (line) return line.slice(line.indexOf(marker) + marker.length).trim();
    // Sent after the response, as a background task.
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`No verification link was logged for ${email}.`);
}
