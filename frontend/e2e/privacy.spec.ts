import { expect, test } from "@playwright/test";
import { API_URL, FRONTEND_URL } from "./support/env";

test("the privacy notice is public, loads nothing from elsewhere, and registration links to it", async ({ page }) => {
  const elsewhere: string[] = [];
  const violations: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith(FRONTEND_URL) && !url.startsWith(API_URL) && !url.startsWith("data:")) elsewhere.push(url);
  });
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) violations.push(message.text());
  });

  await page.goto("/register");
  await page.getByRole("link", { name: "Read our privacy notice" }).click();

  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { level: 1, name: "Privacy notice" })).toBeVisible();
  await expect(page.getByRole("region", { name: "How long it is kept" })).toContainText(
    "Backups are deleted before they are 7 days old, provided one runs every day.",
  );
  // Signed out: the guest header, not the app's.
  await expect(page.getByRole("link", { name: "Sign up" })).toBeVisible();

  const direct = await page.goto("/privacy");
  expect(direct!.status()).toBe(200);
  expect(direct!.headers()["content-security-policy"]).toContain("'nonce-");
  await expect(page.getByRole("heading", { level: 1, name: "Privacy notice" })).toBeVisible();
  expect(elsewhere).toEqual([]);
  expect(violations).toEqual([]);
});
