import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, deferred, json, networkError, noContent } from "@/test/api";
import { authState } from "@/test/render";
import { TWO_FACTOR_ON, renderSettings } from "@/test/settings";
import { fill } from "@/test/user";

// RequireAuth uses the App Router, which only exists in a running Next.js app.
const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const PASSWORD = "my password 123";

async function setup({ twoFactorOn = false } = {}) {
  const { user } = await renderSettings({ account: twoFactorOn ? TWO_FACTOR_ON : undefined });
  await user.click(screen.getByRole("button", { name: "Delete your account" }));
  const dialog = screen.getByRole("dialog", { name: "Delete your account?" });
  return {
    user,
    dialog,
    password: within(dialog).getByLabelText("Enter your password to confirm"),
    submit: within(dialog).getByRole("button", { name: "Delete account" }),
  };
}

async function settle() {
  await act(() => new Promise((resolve) => setImmediate(resolve)));
}

const deleteRequests = () => api.calls("POST", "/auth/delete-account");

describe("DeleteAccountDialog", () => {
  it("says what goes, what stays, and that it can't be undone", async () => {
    const { dialog } = await setup();

    expect(within(dialog).getByRole("heading", { name: "Delete your account?" })).toBeInTheDocument();
    expect(dialog).toHaveTextContent("This erases everything for good. You can't undo it.");
    expect(within(dialog).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Your posts, replies and stories",
      "Your photos and profile details",
      "Your followers and who you follow",
      "Replies by others stay, under an empty placeholder without your name.",
      "Your username becomes available to others right away.",
      "Copies in backups are deleted when those backups expire.",
    ]);
  });

  it("opens on the password, never on the delete button, and gives focus back", async () => {
    const { user, dialog, password } = await setup();
    expect(password).toHaveFocus();

    await fill(user, password, PASSWORD);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete your account" })).toHaveFocus();
    expect(deleteRequests()).toEqual([]);
    expect(authState()).toBe("authenticated");
  });

  it("closes on Escape, and opens again with nothing filled in", async () => {
    const { user, password } = await setup();
    await fill(user, password, PASSWORD);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete your account" }));
    expect(screen.getByLabelText("Enter your password to confirm")).toHaveValue("");
    expect(deleteRequests()).toEqual([]);
  });

  it("is red only once there is an error", async () => {
    const { user, password, submit } = await setup();
    expect(password).not.toHaveAttribute("aria-invalid");

    await user.click(submit);

    expect(password).toHaveAttribute("aria-invalid", "true");
    expect(password).toHaveAccessibleDescription("Enter your password.");
    expect(password).toHaveFocus();
    expect(deleteRequests()).toEqual([]);
  });

  it("gives way to the data download, without deleting anything", async () => {
    const { user, password } = await setup();
    await fill(user, password, PASSWORD);

    await user.click(screen.getByRole("button", { name: /^Download your data first/ }));

    const [dialog, ...rest] = screen.getAllByRole("dialog");
    expect(rest).toEqual([]);
    expect(dialog).toHaveAccessibleName("Download your data");
    const exportPassword = within(dialog).getByLabelText("Password");
    expect(exportPassword).toHaveFocus();
    expect(exportPassword).toHaveValue("");
    expect(deleteRequests()).toEqual([]);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete your account" })).toHaveFocus();
  });

  it("keeps the account when the password is wrong", async () => {
    api.on("POST", "/auth/delete-account", json(400, { detail: "Current password is incorrect." }));
    const { user, password, submit } = await setup();
    await fill(user, password, "wrong password");

    await user.click(submit);

    await waitFor(() => expect(password).toHaveAccessibleDescription("Your password is incorrect."));
    expect(password).toHaveFocus();
    await settle();
    expect(authState()).toBe("authenticated");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("shows the backend's refusal of the password on the field", async () => {
    api.on(
      "POST",
      "/auth/delete-account",
      json(422, { detail: [{ loc: ["body", "password"], msg: "Field required", type: "missing" }] }),
    );
    const { user, password, submit } = await setup();
    await fill(user, password, PASSWORD);

    await user.click(submit);

    await waitFor(() => expect(password).toHaveAccessibleDescription("Field required"));
    expect(authState()).toBe("authenticated");
  });

  it.each([
    ["a server error", json(503, { detail: "Unavailable." }), "Something went wrong. Please try again."],
    ["a forbidden request", json(403, { detail: "Origin not allowed." }), "Something went wrong. Please try again."],
    ["no connection", networkError(), "Couldn't reach Hopsnop. Check your connection and try again."],
    [
      "too many wrong passwords",
      json(429, { detail: "Too many requests. Try again later." }, { "Retry-After": "120" }),
      "Too many attempts. Please wait about 2 minutes before trying again.",
    ],
  ])("explains %s and keeps the account", async (_, reply, message) => {
    api.on("POST", "/auth/delete-account", reply);
    const { user, dialog, password, submit } = await setup();
    await fill(user, password, PASSWORD);

    await user.click(submit);

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(message);
    await settle();
    expect(authState()).toBe("authenticated");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("ends the session here and leads to the login page once the account is deleted", async () => {
    api.on("POST", "/auth/delete-account", noContent());
    const { user, password, submit } = await setup();
    await fill(user, password, PASSWORD);

    await user.click(submit);

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
    expect(deleteRequests().map((call) => call.body)).toEqual([{ password: PASSWORD }]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("sends one request, and can't be closed, while it is on its way", async () => {
    const answer = deferred();
    api.on("POST", "/auth/delete-account", answer.reply);
    const { user, dialog, password } = await setup();
    await fill(user, password, PASSWORD);
    const form = password.closest("form")!;

    // Twice before React renders again, which the disabled button cannot stop.
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(deleteRequests()).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Deleting account…" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Download your data first/ })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();

    await act(() => answer.respond(noContent()));
    await waitFor(() => expect(authState()).toBe("unauthenticated"));
    expect(deleteRequests()).toHaveLength(1);
  });

  it("lets go of the user when the session has already ended", async () => {
    api.on("POST", "/auth/delete-account", json(401, { detail: "Not authenticated." }));
    const { user, password, submit } = await setup();
    await fill(user, password, PASSWORD);

    await user.click(submit);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
    expect(authState()).toBe("unauthenticated");
  });
});

describe("DeleteAccountDialog with two-factor login", () => {
  const HINT = "Can't use the app? Enter one of your recovery codes instead.";

  it("asks for no code while it is off", async () => {
    const { dialog } = await setup();

    expect(within(dialog).queryByLabelText("Code")).not.toBeInTheDocument();
  });

  it("asks for a code while it is on, and sends nothing without one", async () => {
    const { user, dialog, password, submit } = await setup({ twoFactorOn: true });
    const code = within(dialog).getByLabelText("Code");
    expect(code).toHaveAccessibleDescription(HINT);
    await fill(user, password, PASSWORD);

    await user.click(submit);

    expect(code).toHaveAccessibleDescription(
      "Enter a code from your authenticator app or a recovery code.",
    );
    expect(code).toHaveFocus();
    expect(deleteRequests()).toEqual([]);
  });

  it("sends the code as typed and ends the session once the account is gone", async () => {
    api.on("POST", "/auth/delete-account", noContent());
    const { user, dialog, password, submit } = await setup({ twoFactorOn: true });
    await fill(user, password, PASSWORD);
    await fill(user, within(dialog).getByLabelText("Code"), "ABCD-EFGH-JKMN-PQRS");

    await user.click(submit);

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
    expect(deleteRequests().map((call) => call.body)).toEqual([
      { password: PASSWORD, code: "ABCD-EFGH-JKMN-PQRS" },
    ]);
  });

  it("keeps the account and shows a refused code on the code field", async () => {
    api.on("POST", "/auth/delete-account", json(400, { detail: "Invalid code." }));
    const { user, dialog, password, submit } = await setup({ twoFactorOn: true });
    const code = within(dialog).getByLabelText("Code");
    await fill(user, password, PASSWORD);
    await fill(user, code, "123456");

    await user.click(submit);

    await waitFor(() =>
      expect(code).toHaveAccessibleDescription("That code didn't work. Check it and try again."),
    );
    expect(code).toHaveFocus();
    expect(password).not.toBeInvalid();
    expect(authState()).toBe("authenticated");
  });

  it("shows a wrong password on the password field, not the code field", async () => {
    api.on("POST", "/auth/delete-account", json(400, { detail: "Current password is incorrect." }));
    const { user, dialog, password, submit } = await setup({ twoFactorOn: true });
    const code = within(dialog).getByLabelText("Code");
    await fill(user, password, "wrong password");
    await fill(user, code, "123456");

    await user.click(submit);

    await waitFor(() => expect(password).toHaveAccessibleDescription("Your password is incorrect."));
    expect(password).toHaveFocus();
    expect(code).not.toBeInvalid();
    expect(code).toHaveAccessibleDescription(HINT);
    expect(authState()).toBe("authenticated");
  });

  it("asks for a code once the server does, when it was turned on elsewhere", async () => {
    api.on(
      "POST",
      "/auth/delete-account",
      json(400, { detail: "Two-factor code required." }),
      noContent(),
    );
    const { user, dialog, password, submit } = await setup();
    await fill(user, password, PASSWORD);

    await user.click(submit);

    const code = await within(dialog).findByLabelText("Code");
    await waitFor(() => expect(code).toHaveFocus());
    expect(authState()).toBe("authenticated");
    await fill(user, code, "123456");
    await user.click(submit);
    await waitFor(() => expect(authState()).toBe("unauthenticated"));
    expect(deleteRequests().map((call) => call.body)).toEqual([
      { password: PASSWORD },
      { password: PASSWORD, code: "123456" },
    ]);
  });
});
