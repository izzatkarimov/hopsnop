import { expect, test } from "@playwright/test";
import { newAccount } from "./support/accounts";
import { PASSWORD } from "./support/env";
import { verificationLink } from "./support/mail";

test("register, verify by the emailed link, log in and log out", async ({ page }) => {
  const account = newAccount("reg");

  await page.goto("/register");
  await page.getByLabel("Display name", { exact: true }).fill(account.displayName);
  await page.getByLabel("Username", { exact: true }).fill(account.username);
  await page.getByLabel("Email", { exact: true }).fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();

  await page.goto(await verificationLink(account.email));
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
  await page.getByRole("link", { name: "Log in" }).click();

  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Username or email", { exact: true }).fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("tab", { name: "For you" })).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/login$/);
});
