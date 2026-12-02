import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createAccount, logIn } from "./support/accounts";

function post(page: Page, text: string) {
  return page.getByRole("article").filter({ hasText: text });
}

async function publish(page: Page, text: string) {
  await page.getByRole("button", { name: "New post" }).click();
  const dialog = page.getByRole("dialog", { name: "New post" });
  await dialog.getByRole("textbox", { name: "Write a post" }).fill(text);
  await dialog.getByRole("button", { name: "Post" }).click();
  await expect(dialog).toBeHidden();
  await expect(post(page, text)).toBeVisible();
}

test("post, reply, like, repost, delete, and follow into the Following feed", async ({ browser, request }) => {
  const [alice, bob] = await Promise.all([createAccount(request, "poster"), createAccount(request, "reader")]);
  const aliceContext = await browser.newContext();
  const bobContext = await browser.newContext();
  await logIn(aliceContext, alice);
  await logIn(bobContext, bob);
  const asAlice = await aliceContext.newPage();
  const asBob = await bobContext.newPage();
  const kept = `Kept by ${alice.username}`;
  const removed = `Removed by ${alice.username}`;

  await asAlice.goto("/");
  await publish(asAlice, kept);
  await publish(asAlice, removed);
  await post(asAlice, removed).getByRole("button", { name: "More options" }).click();
  await asAlice.getByRole("menuitem", { name: "Delete post" }).click();
  await post(asAlice, removed).getByRole("group", { name: "Delete post" }).getByRole("button", { name: "Delete" }).click();
  await expect(post(asAlice, removed)).toHaveCount(0);

  // For you is every post, newest first.
  await asBob.goto("/");
  await expect(post(asBob, kept)).toBeVisible();
  await expect(post(asBob, removed)).toHaveCount(0);
  const like = post(asBob, kept).getByRole("button", { name: /^Like/ });
  const repost = post(asBob, kept).getByRole("button", { name: /^Repost/ });
  await like.click();
  await expect(like).toHaveAttribute("aria-pressed", "true");
  await repost.click();
  await expect(repost).toHaveAttribute("aria-pressed", "true");

  await post(asBob, kept).getByRole("link", { name: "Reply" }).click();
  await expect(asBob).toHaveURL(/\/posts\//);
  const reply = `Reply from ${bob.username}`;
  await asBob.getByRole("textbox", { name: "Write a reply" }).fill(reply);
  await asBob.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(asBob.getByRole("region", { name: "Replies" }).getByText(reply)).toBeVisible();

  // What Bob did, as Alice sees it.
  await asAlice.reload();
  await expect(post(asAlice, kept).getByRole("button", { name: /^Like/ })).toHaveAccessibleName("Like, 1");
  await expect(post(asAlice, kept).getByRole("button", { name: /^Repost/ })).toHaveAccessibleName("Repost, 1");

  await asBob.goto("/");
  await asBob.getByRole("tab", { name: "Following" }).click();
  await expect(asBob.getByText("Your Following feed is empty")).toBeVisible();
  await asBob.goto(`/users/${alice.username}`);
  const follow = asBob.getByRole("button", { name: "Follow" });
  await follow.click();
  await expect(asBob.getByRole("button", { name: "Following" })).toHaveAttribute("aria-pressed", "true");
  await asBob.goto("/");
  await asBob.getByRole("tab", { name: "Following" }).click();
  await expect(asBob.getByRole("tabpanel").getByRole("article").filter({ hasText: kept })).toBeVisible();

  await aliceContext.close();
  await bobContext.close();
});
