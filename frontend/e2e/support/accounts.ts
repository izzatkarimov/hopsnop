import { randomBytes } from "node:crypto";
import { expect } from "@playwright/test";
import type { APIRequestContext, BrowserContext } from "@playwright/test";
import { API_URL, PASSWORD } from "./env";
import { verificationLink } from "./mail";

export type Account = {
  username: string;
  email: string;
  displayName: string;
};

export function newAccount(prefix: string): Account {
  const suffix = randomBytes(4).toString("hex");
  const username = `${prefix}_${suffix}`;
  return {
    username,
    email: `${username}@example.com`,
    displayName: `${prefix[0].toUpperCase()}${prefix.slice(1)} ${suffix}`,
  };
}

export async function createAccount(request: APIRequestContext, prefix: string): Promise<Account> {
  const account = newAccount(prefix);
  const registered = await request.post(`${API_URL}/auth/register`, {
    data: {
      username: account.username,
      email: account.email,
      password: PASSWORD,
      display_name: account.displayName,
    },
  });
  expect(registered.status()).toBe(202);
  const token = new URL(await verificationLink(account.email)).searchParams.get("token");
  const verified = await request.post(`${API_URL}/auth/verify-email`, { data: { token } });
  expect(verified.status()).toBe(200);
  return account;
}

export async function logIn(context: BrowserContext, account: Account, password = PASSWORD) {
  const answer = await context.request.post(`${API_URL}/auth/login`, {
    data: { identifier: account.username, password },
  });
  expect(answer.status()).toBe(200);
}
