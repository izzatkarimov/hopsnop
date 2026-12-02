import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RequireAuth } from "@/components/auth/require-auth";
import { ProfileChip } from "@/components/layout/profile-chip";
import type { MyProfileResponse } from "@/lib/profiles";
import { api, deferred, json, networkError } from "@/test/api";
import { page, post, viewerAuthor } from "@/test/fixtures";
import { account, authState, renderSignedIn } from "@/test/render";
import { OwnProfile } from "./own-profile";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const OLD_PICTURE = `/users/${account.username}/avatar/0b6f1c3e-6a51-4c71-9a4a-0f1f2b3c4d5e`;

function me(extra: Partial<MyProfileResponse> = {}): MyProfileResponse {
  return {
    id: account.id,
    username: account.username,
    email: account.email,
    email_verified_at: account.email_verified_at,
    two_factor_enabled: false,
    recovery_codes_left: 0,
    display_name: account.display_name,
    bio: "Old bio",
    avatar_url: OLD_PICTURE,
    followers_count: 3,
    following_count: 1,
    created_at: account.created_at,
    ...extra,
  };
}

async function setup(...profileReplies: Parameters<typeof api.on>[2][]) {
  api.on("GET", "/users/me", ...(profileReplies.length ? profileReplies : [json(200, me())]));
  api.on("GET", `/users/${account.username}/posts`, json(200, page([])));
  await renderSignedIn(
    <RequireAuth>
      <ProfileChip />
      <OwnProfile />
    </RequireAuth>,
  );
  return { user: userEvent.setup() };
}

async function openEditor(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Edit profile" }));
  const dialog = screen.getByRole("dialog", { name: "Edit profile" });
  return {
    dialog,
    displayName: within(dialog).getByLabelText("Display name"),
    username: within(dialog).getByLabelText("Username"),
    bio: within(dialog).getByLabelText("Bio"),
    save: within(dialog).getByRole("button", { name: "Save" }),
  };
}

const saves = () => api.calls("PATCH", "/users/me");

describe("OwnProfile", () => {
  it("shows the signed-in user's own profile, with a way to edit it", async () => {
    await setup();

    expect(await screen.findByRole("heading", { name: "Test Viewer" })).toBeInTheDocument();
    expect(screen.getByText("Old bio")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit profile" })).toBeInTheDocument();
    const details = screen.getByRole("region", { name: "Profile details" });
    expect(details).toHaveTextContent("@test_viewer");
    expect(details).toHaveTextContent("Joined January 2026");
    expect(details).toHaveTextContent("3 followers·1 following");
  });

  it("shows one list of posts, replies included, with no tabs, website or email", async () => {
    api.on("GET", "/users/me", json(200, me()));
    api.on(
      "GET",
      `/users/${account.username}/posts`,
      json(200, page([post(1, viewerAuthor), post(2, viewerAuthor, { is_reply: true })])),
    );
    await renderSignedIn(<OwnProfile />);

    const posts = await screen.findByRole("region", { name: "Posts" });
    expect(await within(posts).findAllByRole("article")).toHaveLength(2);
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByText(/website|pinned/i)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(account.email);
  });

  it("explains a failure to load, and loads again on request", async () => {
    await setup(json(503, { detail: "Unavailable." }), json(200, me()));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load your profile");
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "Test Viewer" })).toBeInTheDocument();
  });

  it("lets go of the user when the profile cannot be read without a session", async () => {
    await setup(json(401, { detail: "Not authenticated." }));

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
  });
});

describe("Editing one's profile", () => {
  it("sends only what changed, and shows the saved profile here and in the sidebar", async () => {
    api.on("PATCH", "/users/me", json(200, me({ display_name: "New Name" })));
    const { user } = await setup();
    const { displayName, save } = await openEditor(user);
    expect(save).toBeDisabled();

    await user.clear(displayName);
    await user.type(displayName, "  New Name ");
    await user.click(save);

    expect(await screen.findByRole("heading", { name: "New Name" })).toBeInTheDocument();
    expect(saves().map((call) => call.body)).toEqual([{ display_name: "New Name" }]);
    expect(screen.getByRole("link", { name: "New Name @test_viewer" })).toHaveAttribute("href", "/profile");
    expect(screen.getByText("Profile updated.")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit profile" })).toHaveFocus();
  });

  it("clears exactly the bio that was emptied", async () => {
    api.on("PATCH", "/users/me", json(200, me({ bio: null })));
    const { user } = await setup();
    const { bio, save } = await openEditor(user);

    await user.clear(bio);
    await user.click(save);

    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0].body).toEqual({ bio: null });
  });

  it("has nothing to save while the values only differ by surrounding spaces", async () => {
    const { user } = await setup();
    const { displayName, save } = await openEditor(user);

    await user.type(displayName, "  ");

    expect(save).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(saves()).toEqual([]);
  });

  it("checks the display name and the bio's length before sending", async () => {
    const { user } = await setup();
    const { displayName, bio, save } = await openEditor(user);

    await user.clear(displayName);
    await user.clear(bio);
    await user.click(bio);
    await user.paste("b".repeat(161));
    await user.click(save);

    expect(displayName).toHaveAccessibleDescription("Enter a display name.");
    expect(bio).toHaveAccessibleDescription("Use at most 160 characters. 161/160");
    expect(displayName).toHaveFocus();
    expect(saves()).toEqual([]);
  });

  it("shows the backend's refusal on its field", async () => {
    api.on(
      "PATCH",
      "/users/me",
      json(422, { detail: [{ loc: ["body", "display_name"], msg: "Value error, Use letters, numbers or symbols.", type: "value_error" }] }),
    );
    const { user } = await setup();
    const { displayName, save } = await openEditor(user);

    await user.type(displayName, "!");
    await user.click(save);

    await waitFor(() => expect(displayName).toHaveAccessibleDescription("Use letters, numbers or symbols."));
    expect(displayName).toHaveFocus();
  });

  it("keeps what was typed and explains a failure", async () => {
    api.on("PATCH", "/users/me", json(500, { detail: "Internal server error." }));
    const { user } = await setup();
    const { bio, save } = await openEditor(user);

    await user.type(bio, " and more");
    await user.click(save);

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
    expect(bio).toHaveValue("Old bio and more");
    expect(screen.getByRole("link", { name: "Test Viewer @test_viewer" })).toBeInTheDocument();
  });

  it("saves once, however often it is sent at the same moment", async () => {
    const answer = deferred();
    api.on("PATCH", "/users/me", answer.reply);
    const { user } = await setup();
    const { bio } = await openEditor(user);
    await user.type(bio, "!");
    const form = bio.closest("form")!;

    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(saves()).toHaveLength(1);
    await act(() => answer.respond(json(200, me({ bio: "Old bio!" }))));
    expect(await screen.findByText("Old bio!")).toBeInTheDocument();
  });

  it("lets go of the user when saving finds the session ended", async () => {
    api.on("PATCH", "/users/me", json(401, { detail: "Not authenticated." }));
    const { user } = await setup();
    const { bio } = await openEditor(user);
    await user.type(bio, "!");

    fireEvent.submit(bio.closest("form")!);

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
  });

  it("opens on the display name, with the username read-only and the bio counted", async () => {
    const { user } = await setup();
    const { dialog, displayName, username, bio } = await openEditor(user);

    expect(displayName).toHaveFocus();
    expect(username).toHaveAttribute("readonly");
    expect(username).toHaveValue("test_viewer");
    expect(username).toHaveAccessibleDescription("Your username can't be changed.");
    expect(dialog).toHaveTextContent("Your email is never shown on your profile.");
    expect(dialog).not.toHaveTextContent(/birthday|website/i);

    await user.clear(bio);
    await user.type(bio, " 🌱🌱 ");
    expect(bio).toHaveAccessibleDescription("2/160");
  });

  it("accepts a bio of exactly 160 characters, an emoji being one", async () => {
    const bioText = "🌱".repeat(160);
    api.on("PATCH", "/users/me", json(200, me({ bio: bioText })));
    const { user } = await setup();
    const { bio, save } = await openEditor(user);

    await user.clear(bio);
    await user.click(bio);
    await user.paste(bioText);
    await user.click(save);

    await waitFor(() => expect(saves().map((call) => call.body)).toEqual([{ bio: bioText }]));
  });

  it.each([
    [
      "a forbidden change",
      json(403, { detail: "Origin not allowed." }),
      "Something went wrong. Please try again.",
    ],
    [
      "a rate limit",
      json(429, { detail: "Too many requests." }, { "Retry-After": "30" }),
      "Too many attempts. Please wait 30 seconds before trying again.",
    ],
    [
      "no connection",
      networkError(),
      "Couldn't reach Hopsnop. Check your connection and try again.",
    ],
    [
      "a refusal of no field in particular",
      json(422, { detail: "Not accepted." }),
      "Some details were not accepted. Check them and try again.",
    ],
  ])("explains %s, keeps what was typed and can be sent again", async (_, reply, message) => {
    api.on("PATCH", "/users/me", reply);
    const { user } = await setup();
    const { dialog, bio, save } = await openEditor(user);
    await user.type(bio, "!");
    await user.click(save);

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(message);
    expect(bio).toHaveValue("Old bio!");
    expect(save).toBeEnabled();
  });

  it("can't be closed while it is being saved", async () => {
    const answer = deferred();
    api.on("PATCH", "/users/me", answer.reply);
    const { user } = await setup();
    const { dialog, bio, save } = await openEditor(user);
    await user.type(bio, "!");
    await user.click(save);

    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();

    await act(() => answer.respond(json(200, me({ bio: "Old bio!" }))));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("Leaving the edit dialog", () => {
  it.each(["Cancel", "Escape"])("closes at once on %s when nothing was changed", async (way) => {
    const { user } = await setup();
    await openEditor(user);

    if (way === "Escape") await user.keyboard("{Escape}");
    else await user.click(screen.getByRole("button", { name: way }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(saves()).toEqual([]);
  });

  it("asks before changes are lost, and keeps them on request", async () => {
    const { user } = await setup();
    const { dialog, bio, displayName } = await openEditor(user);
    await user.type(bio, " and more");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(within(dialog).getByRole("group", { name: "Discard your changes?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep editing" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Discard your changes?" })).not.toBeInTheDocument();
    expect(bio).toHaveValue("Old bio and more");
    expect(displayName).toHaveFocus();
  });

  it("drops the changes only when told to", async () => {
    const { user } = await setup();
    const { bio } = await openEditor(user);
    await user.type(bio, " and more");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Discard" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Old bio")).toBeInTheDocument();
    expect(saves()).toEqual([]);
  });
});

describe("Copying the profile's link", () => {
  it("copies its plain address and says so for a while", async () => {
    const { user } = await setup();
    await screen.findByRole("heading", { name: "Test Viewer" });

    await user.click(screen.getByRole("button", { name: "Copy profile link" }));

    expect(await navigator.clipboard.readText()).toBe(
      `${window.location.origin}/users/test_viewer`,
    );
    expect(screen.getByText("Link copied.")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("button", { name: "More options" })).not.toBeInTheDocument();
  });

  it("says when the browser refuses", async () => {
    const { user } = await setup();
    await screen.findByRole("heading", { name: "Test Viewer" });
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("Denied."));

    await user.click(screen.getByRole("button", { name: "Copy profile link" }));

    expect(
      await screen.findByText("Couldn't copy the link: this browser didn't allow it."),
    ).toBeInTheDocument();
  });
});
