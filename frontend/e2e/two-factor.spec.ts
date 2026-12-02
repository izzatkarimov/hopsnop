import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createAccount, logIn } from "./support/accounts";
import type { Account } from "./support/accounts";
import { NEW_PASSWORD, PASSWORD } from "./support/env";
import { Authenticator } from "./support/totp";

async function logOut(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
}

async function logInWithCode(page: Page, account: Account, password: string, code: string) {
  await page.goto("/login");
  await page.getByLabel("Username or email", { exact: true }).fill(account.username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Two-factor login" })).toBeVisible();
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("tab", { name: "For you" })).toBeVisible();
}

test("turn on two-factor login, log in with codes, then export, change the password and delete with one", async ({
  page,
  request,
}) => {
  // Two TOTP uses may wait for the next 30-second step.
  test.slow();
  const account = await createAccount(request, "guarded");
  await logIn(page.context(), account);

  await page.goto("/settings");
  await page.getByRole("button", { name: /^Two-factor login/ }).click();
  const setup = page.getByRole("dialog", { name: "Two-factor login" });
  await setup.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await setup.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Scan this QR code" })).toBeVisible();
  const app = new Authenticator(await setup.locator('code[translate="no"]').innerText());
  await page.getByLabel("6-digit code from the app", { exact: true }).fill(await app.next());
  await page.getByRole("button", { name: "Turn on" }).click();

  const saved = page.getByRole("dialog", { name: "Recovery codes" });
  const codes = saved.getByRole("list", { name: "Recovery codes" }).locator('li span:not([aria-hidden="true"])');
  await expect(codes).toHaveCount(10);
  const recovery = await codes.allInnerTexts();
  await saved.getByRole("checkbox", { name: "I saved these codes somewhere safe" }).check();
  await saved.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: /^Two-factor login/ })).toContainText("On");

  await logOut(page);
  await logInWithCode(page, account, PASSWORD, await app.next());
  await logOut(page);
  await logInWithCode(page, account, PASSWORD, recovery[0]);

  await page.goto("/settings");
  await page.getByRole("button", { name: "Download your data" }).click();
  const exporting = page.getByRole("dialog", { name: "Download your data" });
  await exporting.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await exporting.getByLabel("Code", { exact: true }).fill(await app.next());
  const downloading = page.waitForEvent("download");
  await exporting.getByRole("button", { name: "Download" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(new RegExp(`^hopsnop-export-${account.username}-.+\\.zip$`));
  const archive = await download.createReadStream();
  const [first] = await archive.take(1).toArray();
  expect(Buffer.from(first).subarray(0, 2).toString("latin1")).toBe("PK");

  await page.getByRole("button", { name: "Change password" }).click();
  const changing = page.getByRole("dialog", { name: "Change password" });
  await changing.getByLabel("Current password", { exact: true }).fill(PASSWORD);
  await changing.getByLabel("Code", { exact: true }).fill(recovery[1]);
  await changing.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await changing.getByLabel("Confirm new password", { exact: true }).fill(NEW_PASSWORD);
  await changing.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Your password has been changed.")).toBeVisible();

  await logOut(page);
  await logInWithCode(page, account, NEW_PASSWORD, recovery[2]);

  await page.goto("/settings");
  await page.getByRole("button", { name: "Delete your account" }).click();
  const deleting = page.getByRole("dialog", { name: "Delete your account?" });
  await deleting.getByLabel("Enter your password to confirm", { exact: true }).fill(NEW_PASSWORD);
  await deleting.getByLabel("Code", { exact: true }).fill(recovery[3]);
  await deleting.getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel("Username or email", { exact: true }).fill(account.username);
  await page.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("Incorrect username, email or password.")).toBeVisible();
});
