import { expect, test } from "@playwright/test";
import { createAccount, logIn } from "./support/accounts";
import { API_URL } from "./support/env";

test("pages carry a nonce CSP that every script follows, and nothing breaks it", async ({ page, request }) => {
  await logIn(page.context(), await createAccount(request, "csp"));
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) violations.push(message.text());
  });

  const response = await page.goto("/");
  await expect(page.getByRole("tab", { name: "For you" })).toBeVisible();

  const policy = response!.headers()["content-security-policy"];
  const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
  expect(policy).toContain("script-src 'self' 'nonce-");
  expect(nonce).toBeTruthy();
  // The browser hides the attribute; the property keeps it.
  const nonces = await page.locator("script").evaluateAll((scripts) =>
    scripts.map((script) => (script as HTMLScriptElement).nonce),
  );
  expect(nonces.length).toBeGreaterThan(0);
  expect(new Set(nonces)).toEqual(new Set([nonce]));

  const again = await page.reload();
  expect(again!.headers()["content-security-policy"]).not.toContain(`'nonce-${nonce}'`);
  expect(violations).toEqual([]);
});

test("markup injected with an inline handler is blocked, and the block is reported", async ({ page, request }) => {
  await logIn(page.context(), await createAccount(request, "xss"));
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) violations.push(message.text());
  });
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "For you" })).toBeVisible();

  // What a stored XSS would look like once it reached the DOM.
  await page.evaluate(() => {
    const injected = document.createElement("div");
    injected.innerHTML = '<img src="data:," onerror="window.injectedRan = true">';
    document.body.append(injected);
  });

  await expect.poll(() => violations.length).toBeGreaterThan(0);
  expect(violations[0]).toContain("inline event handler");
  expect(await page.evaluate(() => "injectedRan" in window)).toBe(false);
});

test("the session cookie is HttpOnly and out of reach of the page's scripts", async ({ page, request }) => {
  await logIn(page.context(), await createAccount(request, "cookie"));
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "For you" })).toBeVisible();

  const [session] = (await page.context().cookies(API_URL)).filter((cookie) => cookie.name === "hopsnop_session");
  expect(session).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
  // Ports don't separate cookies, so a readable one would show up here.
  expect(await page.evaluate(() => document.cookie)).not.toContain("hopsnop_session");
  expect(await page.evaluate(() => document.cookie)).not.toContain(session.value);
});
