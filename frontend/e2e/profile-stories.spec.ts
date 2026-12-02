import { expect, test } from "@playwright/test";
import type { Locator } from "@playwright/test";
import { createAccount, logIn } from "./support/accounts";
import { API_URL } from "./support/env";
import { png } from "./support/png";

async function expectLoadedFromApi(image: Locator) {
  await expect(image).toHaveAttribute("src", new RegExp(`^${API_URL}/`));
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
}

test("edit the profile, upload an avatar, and add a story a follower sees", async ({ browser, request }) => {
  const [alice, bob] = await Promise.all([createAccount(request, "author"), createAccount(request, "follower")]);
  const aliceContext = await browser.newContext();
  const bobContext = await browser.newContext();
  await logIn(aliceContext, alice);
  await logIn(bobContext, bob);
  const asAlice = await aliceContext.newPage();
  const asBob = await bobContext.newPage();
  const newName = `Renamed ${alice.username.slice(-8)}`;
  const bio = `Bio of ${alice.username}`;

  await asAlice.goto("/profile");
  await asAlice.getByRole("button", { name: "Edit profile" }).click();
  const edit = asAlice.getByRole("dialog", { name: "Edit profile" });
  await edit.getByLabel("Display name", { exact: true }).fill(newName);
  await edit.getByLabel("Bio", { exact: true }).fill(bio);
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  await expect(asAlice.getByRole("heading", { name: newName })).toBeVisible();
  await expect(asAlice.getByText(bio)).toBeVisible();

  await asAlice.getByRole("button", { name: "Edit profile" }).click();
  await edit.getByRole("button", { name: "Change profile photo" }).click();
  const photo = asAlice.getByRole("dialog", { name: "Profile photo" });
  await photo
    .getByLabel("Choose photo", { exact: true })
    .setInputFiles({ name: "avatar.png", mimeType: "image/png", buffer: png(320, 240, [40, 120, 200]) });
  await photo.getByRole("button", { name: "Save" }).click();
  await expect(edit.getByText("Photo saved.")).toBeVisible();
  await edit.getByRole("button", { name: "Close" }).click();
  await expect(edit).toBeHidden();
  await asAlice.reload();
  await expectLoadedFromApi(asAlice.getByRole("main").locator("img").first());

  await asAlice.goto("/");
  await asAlice.getByRole("button", { name: "Add a story" }).click();
  const story = asAlice.getByRole("dialog", { name: "New story" });
  await story
    .getByLabel("Choose photo", { exact: true })
    .setInputFiles({ name: "story.png", mimeType: "image/png", buffer: png(360, 640, [220, 90, 60]) });
  await story.getByRole("button", { name: "Next" }).click();
  await story.getByLabel("Caption", { exact: true }).fill(`A story by ${alice.username}`);
  await story.getByRole("button", { name: "Share story" }).click();
  await expect(story).toBeHidden();
  await expect(asAlice.getByRole("button", { name: "Your story" })).toBeVisible();

  await asBob.goto(`/users/${alice.username}`);
  await asBob.getByRole("button", { name: "Follow" }).click();
  await expect(asBob.getByRole("button", { name: "Following" })).toBeVisible();
  await asBob.goto("/");
  await asBob.getByRole("button", { name: `Stories by ${newName}, new` }).click();
  const viewer = asBob.getByRole("dialog");
  await expect(viewer.getByText(`A story by ${alice.username}`)).toBeVisible();
  await expectLoadedFromApi(viewer.locator("img").last());
  await asBob.keyboard.press("Escape");
  await expect(asBob.getByRole("button", { name: `Stories by ${newName}, all seen` })).toBeVisible();

  await asAlice.reload();
  await asAlice.getByRole("button", { name: "Your story" }).click();
  await expect(asAlice.getByRole("dialog").getByText("Seen by 1")).toBeVisible();

  await aliceContext.close();
  await bobContext.close();
});
