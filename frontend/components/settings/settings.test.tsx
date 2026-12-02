import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/components/auth/auth-provider";
import { RequireAuth } from "@/components/auth/require-auth";
import { api, deferred, json, noContent } from "@/test/api";
import { myProfile } from "@/test/fixtures";
import { account, authState } from "@/test/render";
import { TWO_FACTOR_ON, another, current, other, renderSettings } from "@/test/settings";
import { fill } from "@/test/user";
import { Settings } from "./settings";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const scrollIntoView = vi.fn();

beforeEach(() => {
  // jsdom doesn't scroll.
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

const EMAIL = "only.for.settings@example.com";

function card(name: string) {
  return screen.getByRole("region", { name });
}

describe("The account card", () => {
  it("shows the name, username and email, and lets only the name be changed", async () => {
    await renderSettings({ account: { email: EMAIL } });

    const rows = card("Account");
    expect(rows).toHaveTextContent("Display name Test Viewer");
    expect(rows).toHaveTextContent("Username @test_viewer");
    expect(rows).toHaveTextContent(`Email Verified ${EMAIL}`);
    expect(within(rows).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Display name Test Viewer",
    ]);
  });

  it("doesn't call an unverified address verified", async () => {
    await renderSettings({ account: { email: EMAIL, email_verified_at: null } });

    expect(card("Account")).toHaveTextContent(`Email ${EMAIL}`);
    expect(screen.queryByText("Verified")).not.toBeInTheDocument();
  });

  it("opens Edit profile, shows what was saved and gives focus back", async () => {
    api.on("PATCH", "/users/me", json(200, myProfile({ display_name: "New Name" })));
    const { user } = await renderSettings();
    await user.click(screen.getByRole("button", { name: /^Display name/ }));
    const name = within(screen.getByRole("dialog", { name: "Edit profile" })).getByLabelText(
      "Display name",
    );
    expect(name).toHaveFocus();

    await user.clear(name);
    await fill(user, name, "New Name");
    await user.click(screen.getByRole("button", { name: "Save" }));

    const row = await screen.findByRole("button", { name: "Display name New Name" });
    expect(row).toHaveFocus();
    expect(screen.getByText("Profile updated.")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("explains a failure to load, keeps the rest usable, and loads again on request", async () => {
    const { user } = await renderSettings({
      accountReplies: [json(503, { detail: "Unavailable." }), json(200, myProfile())],
    });

    expect(within(card("Account")).getByRole("alert")).toHaveTextContent("Couldn't load your account");
    expect(card("Security")).toHaveTextContent("Two-factor login Couldn't be loaded");
    expect(screen.getByRole("button", { name: "Log out" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Change password" })).toBeEnabled();

    await user.click(within(card("Account")).getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("@test_viewer")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Two-factor login/ })).toBeInTheDocument();
  });

  it("lets go of the user when the session has ended", async () => {
    await renderSettings({ accountReplies: [json(401, { detail: "Not authenticated." })] });

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
  });
});

describe("The email address", () => {
  function AuthProbe() {
    return <pre data-testid="auth">{JSON.stringify(useAuth())}</pre>;
  }

  async function visit() {
    api.on("GET", "/auth/me", json(200, { ...account, email: EMAIL }));
    api.on("GET", "/users/me", json(200, myProfile({ email: EMAIL })));
    api.on("GET", "/auth/sessions", json(200, [current]));
    const page = (open: boolean) => (
      <AuthProvider>
        <AuthProbe />
        <RequireAuth>{open ? <Settings /> : <p>Another page</p>}</RequireAuth>
      </AuthProvider>
    );
    const { rerender } = render(page(true));
    expect(await screen.findByText(EMAIL)).toBeInTheDocument();
    return {
      user: userEvent.setup(),
      leave: () => rerender(page(false)),
      comeBack: () => rerender(page(true)),
    };
  }

  function authValue() {
    return screen.getByTestId("auth").textContent;
  }

  it("never reaches the auth state, also after the profile was saved from Settings", async () => {
    api.on("PATCH", "/users/me", json(200, myProfile({ email: EMAIL, display_name: "New Name" })));
    const { user, leave } = await visit();
    expect(authValue()).toContain("test_viewer");
    expect(authValue()).not.toContain("@example.com");

    await user.click(screen.getByRole("button", { name: /^Display name/ }));
    await fill(user, screen.getByLabelText("Display name"), "!");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(authValue()).toContain("New Name"));
    expect(authValue()).not.toContain("@example.com");

    leave();
    expect(authValue()).not.toContain("@example.com");
  });

  it("is gone when the page is left, and loaded again on the way back", async () => {
    const { leave, comeBack } = await visit();

    leave();
    expect(document.body.innerHTML).not.toContain(EMAIL);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(EMAIL);

    comeBack();
    expect(screen.queryByText(EMAIL)).not.toBeInTheDocument();
    expect(await screen.findByText(EMAIL)).toBeInTheDocument();
    expect(api.calls("GET", "/users/me")).toHaveLength(2);
  });
});

describe("The security card", () => {
  it("says nothing about when the password was changed", async () => {
    await renderSettings();

    expect(card("Security")).not.toHaveTextContent(/changed \d|ago|recently/i);
  });

  it("keeps log out reachable, for this browser", async () => {
    api.on("POST", "/auth/logout", noContent());
    const { user } = await renderSettings({ sessionsReplies: [json(503, { detail: "Unavailable." })] });
    expect(card("Security")).toHaveTextContent("Log out End your session in this browser");

    await user.click(screen.getByRole("button", { name: "Log out" }));

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
  });

  it("clears a message once something else is opened", async () => {
    api.on("POST", "/auth/change-password", json(200, { message: "Password has been changed." }));
    const { user } = await renderSettings();
    await user.click(screen.getByRole("button", { name: "Change password" }));
    const dialog = within(screen.getByRole("dialog"));
    await fill(user, dialog.getByLabelText("Current password"), "current password 1");
    await fill(user, dialog.getByLabelText("New password"), "a new password 2");
    await fill(user, dialog.getByLabelText("Confirm new password"), "a new password 2");
    await user.click(dialog.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText(/^Your password has been changed\./)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Download your data" }));

    expect(screen.queryByText(/^Your password has been changed\./)).not.toBeInTheDocument();
  });
});

describe("The privacy checkup", () => {
  function checkup() {
    return within(screen.getByRole("complementary", { name: "Panel" })).getByRole("region", {
      name: "Privacy checkup",
    });
  }

  function steps() {
    return within(checkup()).getAllByRole("listitem").map((item) => item.textContent);
  }

  it("is done with two-factor login on and only this browser logged in", async () => {
    await renderSettings({ account: TWO_FACTOR_ON });

    expect(checkup()).toHaveTextContent("All done");
    expect(checkup()).toHaveTextContent("2 of 2");
    expect(steps()).toEqual(["Done: Two-factor login is on", "Done: Only this browser is logged in"]);
    expect(within(checkup()).queryByRole("button")).not.toBeInTheDocument();
    expect(checkup()).not.toHaveTextContent(/password/i);
  });

  it.each([
    [[current, other], "To do: Review 1 other session"],
    [[current, other, another], "To do: Review 2 other sessions"],
  ])("leads to the sessions when there are others", async (sessions, step) => {
    const { user } = await renderSettings({ account: TWO_FACTOR_ON, sessions: [sessions] });

    expect(checkup()).toHaveTextContent("You're almost there");
    expect(checkup()).toHaveTextContent("1 of 2");
    expect(steps()).toEqual(["Done: Two-factor login is on", step]);

    await user.click(within(checkup()).getByRole("button", { name: "Review sessions" }));
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "Where you're logged in" })).toHaveFocus();
  });

  it("opens the setup when only two-factor login is left", async () => {
    const { user } = await renderSettings();

    expect(steps()).toEqual(["To do: Turn on two-factor login", "Done: Only this browser is logged in"]);
    await user.click(within(checkup()).getByRole("button", { name: "Set up two-factor" }));

    expect(screen.getByRole("dialog", { name: "Two-factor login" })).toHaveTextContent("Step 1 of 3");
  });

  it("has both steps to go", async () => {
    await renderSettings({ sessions: [[current, other]] });

    expect(checkup()).toHaveTextContent("Two steps to go");
    expect(checkup()).toHaveTextContent("0 of 2");
    expect(within(checkup()).getByRole("button", { name: "Review sessions" })).toBeInTheDocument();
  });

  it("follows what is done on the page", async () => {
    api.on("POST", "/auth/sessions/revoke-others", json(200, { revoked_count: 1 }));
    const { user } = await renderSettings({
      account: TWO_FACTOR_ON,
      sessions: [[current, other], [current]],
    });

    await user.click(screen.getByRole("button", { name: "Log out of all other sessions" }));
    await user.click(screen.getByRole("button", { name: "Log out others" }));

    await waitFor(() => expect(checkup()).toHaveTextContent("2 of 2"));
  });

  it.each([
    ["the account", { accountReplies: [json(503, { detail: "Unavailable." })] }],
    ["the sessions", { sessionsReplies: [json(503, { detail: "Unavailable." })] }],
  ])("claims nothing when %s can't be loaded", async (_, replies) => {
    await renderSettings(replies);

    expect(screen.queryByRole("region", { name: "Privacy checkup" })).not.toBeInTheDocument();
  });

  it("claims nothing until both are known", async () => {
    const answer = deferred();
    const page = renderSettings({ sessionsReplies: [answer.reply] });
    expect(await screen.findByText("@test_viewer")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Privacy checkup" })).not.toBeInTheDocument();

    await act(() => answer.respond(json(200, [current])));
    await page;
    expect(checkup()).toHaveTextContent("1 of 2");
  });
});

describe("The data card", () => {
  it("links to the privacy notice", async () => {
    await renderSettings();

    const card = screen.getByRole("region", { name: "Your data" });
    expect(within(card).getByRole("link", { name: "Read the privacy notice" })).toHaveAttribute(
      "href",
      "/privacy",
    );
  });
});
