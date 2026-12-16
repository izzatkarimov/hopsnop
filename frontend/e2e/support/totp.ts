import { createHmac } from "node:crypto";

const STEP_MS = 30_000;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32(text: string): Buffer {
  let bits = "";
  for (const char of text.replace(/[\s=]/g, "").toUpperCase()) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) throw new Error(`Not base32: ${char}`);
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((byte) => parseInt(byte, 2)));
}

/** RFC 6238 with SHA-1 and 6 digits, written apart from the backend's own. */
export function totp(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", base32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, "0");
}

export class Authenticator {
  private readonly secret: string;
  private lastStep = -1;

  constructor(secret: string) {
    this.secret = secret;
  }

  async next(): Promise<string> {
    const current = Math.floor(Date.now() / STEP_MS);
    const step = Math.max(current, this.lastStep + 1);
    if (step > current + 1) {
      await new Promise((done) => setTimeout(done, (step - 1) * STEP_MS - Date.now() + 500));
    }
    this.lastStep = step;
    return totp(this.secret, step);
  }
}
