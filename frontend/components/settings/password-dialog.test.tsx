import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, deferred, json, networkError } from "@/test/api";
import { TOO_EASY_TO_GUESS, passwordTooEasy } from "@/test/fixtures";
import { authState } from "@/test/render";
import { TWO_FACTOR_ON, other, current as thisSession, renderSettings } from "@/test/settings";
import { fill } from "@/test/user";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const CURRENT = "current password 1";
const NEW = "a new password 2";
const CHANGED = "Your password has been changed. Any other sessions have been logged out.";

async function setup({ twoFactorOn = false } = {}) {
  const { user } = await renderSettings({
    account: twoFactorOn ? TWO_FACTOR_ON : undefined,
    sessions: [[thisSession, other], [thisSession]],
  });
  await user.click(screen.getByRole("button", { name: "Change password" }));
  const dialog = screen.getByRole("dialog", { name: "Change password" });
  return {
    user,
    dialog,
    current: within(dialog).getByLabelText("Current password"),
    next: within(dialog).getByLabelText("New password"),
    confirm: within(dialog).getByLabelText("Confirm new password"),
    submit: within(dialog).getByRole("button", { name: "Change password" }),
  };
}

type Fields = Awaited<ReturnType<typeof setup>>;

async function fillIn({ user, current, next, confirm }: Fields, values = [CURRENT, NEW, NEW]) {
  const [a, b, c] = values;
  if (a) await fill(user, current, a);
  if (b) await fill(user, next, b);
  if (c) await fill(user, confirm, c);
}

const changeRequests = () => api.calls("POST", "/auth/change-password");

describe("PasswordDialog", () => {
  it("opens on the current password, says what it does, and gives focus back", async () => {
    const { user, dialog, current, next } = await setup();

    expect(current).toHaveFocus();
    expect(next).toHaveAccessibleDescription(
      "Use 15 to 128 characters. Not a common password, your username or your email.",
    );
    expect(dialog).toHaveTextContent("You stay logged in in this browser.");

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change password" })).toHaveFocus();
  });

  it("forgets what was typed when it is closed", async () => {
    const fields = await setup();
    await fillIn(fields);
    await fields.user.keyboard("{Escape}");

    await fields.user.click(screen.getByRole("button", { name: "Change password" }));

    expect(screen.getByLabelText("Current password")).toHaveValue("");
    expect(changeRequests()).toEqual([]);
  });

  it("asks for every field and sends nothing until they are given", async () => {
    const fields = await setup();

    await fields.user.click(fields.submit);

    expect(fields.current).toHaveAccessibleDescription("Enter your current password.");
    expect(fields.next).toHaveAccessibleDescription("Choose a password.");
    expect(fields.confirm).toHaveAccessibleDescription("Enter the new password again.");
    for (const input of [fields.current, fields.next, fields.confirm]) expect(input).toBeInvalid();
    expect(fields.current).toHaveFocus();
    expect(changeRequests()).toEqual([]);
  });

  it("checks that the confirmation matches before sending", async () => {
    const fields = await setup();
    await fillIn(fields, [CURRENT, NEW, `${NEW}!`]);

    await fields.user.click(fields.submit);

    expect(fields.confirm).toHaveAccessibleDescription("The passwords don't match.");
    expect(fields.confirm).toHaveFocus();
    expect(changeRequests()).toEqual([]);

    await fields.user.type(fields.next, "x");
    expect(fields.confirm).toBeValid();
  });

  it("holds the new password to the backend's minimum before sending", async () => {
    const fields = await setup();
    await fillIn(fields, [CURRENT, "short", "short"]);

    await fields.user.click(fields.submit);

    expect(fields.next).toHaveAccessibleDescription("Use at least 15 characters.");
    expect(fields.next).toHaveFocus();
    expect(changeRequests()).toEqual([]);
  });

  it("changes the password, closes, says what happened and loads the sessions again", async () => {
    api.on("POST", "/auth/change-password", json(200, { message: "Password has been changed." }));
    const fields = await setup();
    await fillIn(fields);

    await fields.user.click(fields.submit);

    expect(await screen.findByText(CHANGED)).toHaveAttribute("role", "status");
    expect(changeRequests().map((call) => call.body)).toEqual([
      { current_password: CURRENT, new_password: NEW },
    ]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change password" })).toHaveFocus();
    expect(await screen.findByText("You aren't logged in anywhere else.")).toBeInTheDocument();
    expect(api.calls("GET", "/auth/sessions")).toHaveLength(2);
    expect(api.calls("DELETE")).toEqual([]);
    expect(authState()).toBe("authenticated");
  });

  it("shows a wrong current password on its field, and keeps the session", async () => {
    api.on("POST", "/auth/change-password", json(400, { detail: "Current password is incorrect." }));
    const fields = await setup();
    await fillIn(fields);

    await fields.user.click(fields.submit);

    await waitFor(() =>
      expect(fields.current).toHaveAccessibleDescription("Your current password is incorrect."),
    );
    expect(fields.current).toHaveFocus();
    expect(fields.next).toHaveValue(NEW);
    expect(authState()).toBe("authenticated");
    expect(api.calls("GET", "/auth/sessions")).toHaveLength(1);
  });

  it("shows the backend's refusal of a too easy new password on that field, and keeps it", async () => {
    api.on("POST", "/auth/change-password", passwordTooEasy("new_password"));
    const fields = await setup();
    await fillIn(fields, [CURRENT, "manchesterunited", "manchesterunited"]);

    await fields.user.click(fields.submit);

    await waitFor(() => expect(fields.next).toHaveAccessibleDescription(TOO_EASY_TO_GUESS));
    expect(fields.next).toHaveFocus();
    expect(fields.next).toHaveValue("manchesterunited");
    expect(screen.getByRole("dialog", { name: "Change password" })).toBeInTheDocument();
  });

  it("shows the backend's own refusal of the new password on that field", async () => {
    api.on(
      "POST",
      "/auth/change-password",
      json(422, {
        detail: [
          {
            loc: ["body", "new_password"],
            msg: "Value error, Password must be at least 14 characters long.",
            type: "value_error",
          },
        ],
      }),
    );
    const fields = await setup();
    await fillIn(fields);

    await fields.user.click(fields.submit);

    await waitFor(() =>
      expect(fields.next).toHaveAccessibleDescription("Password must be at least 14 characters long."),
    );
    expect(fields.next).toHaveFocus();
  });

  it.each([
    ["a server error", json(500, { detail: "Internal server error." }), "Something went wrong. Please try again."],
    ["a forbidden request", json(403, { detail: "Origin not allowed." }), "Something went wrong. Please try again."],
    ["no connection", networkError(), "Couldn't reach Hopsnop. Check your connection and try again."],
    [
      "too many wrong passwords",
      json(429, { detail: "Too many requests. Try again later." }, { "Retry-After": "600" }),
      "Too many attempts. Please wait about 10 minutes before trying again.",
    ],
    [
      "a refusal of no field in particular",
      json(422, { detail: "Not accepted." }),
      "Some details were not accepted. Check them and try again.",
    ],
  ])("explains %s and keeps what was typed", async (_, reply, message) => {
    api.on("POST", "/auth/change-password", reply);
    const fields = await setup();
    await fillIn(fields);

    await fields.user.click(fields.submit);

    expect(await within(fields.dialog).findByRole("alert")).toHaveTextContent(message);
    expect(fields.current).toHaveValue(CURRENT);
    expect(fields.submit).toBeEnabled();
  });

  it("sends one request, and can't be closed, while it is on its way", async () => {
    const answer = deferred();
    api.on("POST", "/auth/change-password", answer.reply);
    const fields = await setup();
    await fillIn(fields);
    const form = fields.current.closest("form")!;

    // Twice before React renders again, which the disabled button cannot stop.
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(changeRequests()).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Changing password…" })).toBeDisabled();
    await fields.user.keyboard("{Escape}");
    expect(fields.dialog).toBeInTheDocument();

    await act(() => answer.respond(json(200, { message: "Password has been changed." })));
    expect(await screen.findByText(CHANGED)).toBeInTheDocument();
    expect(changeRequests()).toHaveLength(1);
  });

  it("lets go of the user when the backend says the session has ended", async () => {
    api.on("POST", "/auth/change-password", json(401, { detail: "Not authenticated." }));
    const fields = await setup();
    await fillIn(fields);

    await fields.user.click(fields.submit);

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
  });
});

describe("PasswordDialog with two-factor login", () => {
  const HINT = "Can't use the app? Enter one of your recovery codes instead.";
  const MESSAGE = json(200, { message: "Password has been changed." });

  it("asks for no code while it is off", async () => {
    const { dialog } = await setup();

    expect(within(dialog).queryByLabelText("Code")).not.toBeInTheDocument();
  });

  it("asks for a code right after the current password, and sends nothing without one", async () => {
    const fields = await setup({ twoFactorOn: true });
    const code = within(fields.dialog).getByLabelText("Code");
    expect(code).toHaveAccessibleDescription(HINT);
    expect(code.compareDocumentPosition(fields.current)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
    expect(code.compareDocumentPosition(fields.next)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await fillIn(fields);

    await fields.user.click(fields.submit);

    expect(code).toHaveAccessibleDescription(
      "Enter a code from your authenticator app or a recovery code.",
    );
    expect(code).toHaveFocus();
    expect(changeRequests()).toEqual([]);
  });

  it("sends the code as typed with the passwords", async () => {
    api.on("POST", "/auth/change-password", MESSAGE);
    const fields = await setup({ twoFactorOn: true });
    await fillIn(fields);
    await fill(fields.user, within(fields.dialog).getByLabelText("Code"), "123 456");

    await fields.user.click(fields.submit);

    await waitFor(() => expect(screen.getByText(CHANGED)).toBeInTheDocument());
    expect(changeRequests().map((call) => call.body)).toEqual([
      { current_password: CURRENT, new_password: NEW, code: "123 456" },
    ]);
  });

  it("shows a refused code on the code field", async () => {
    api.on("POST", "/auth/change-password", json(400, { detail: "Invalid code." }));
    const fields = await setup({ twoFactorOn: true });
    const code = within(fields.dialog).getByLabelText("Code");
    await fillIn(fields);
    await fill(fields.user, code, "123456");

    await fields.user.click(fields.submit);

    await waitFor(() =>
      expect(code).toHaveAccessibleDescription("That code didn't work. Check it and try again."),
    );
    expect(code).toHaveFocus();
    expect(fields.current).not.toBeInvalid();
  });

  it("shows a wrong current password on its field, not the code field", async () => {
    api.on("POST", "/auth/change-password", json(400, { detail: "Current password is incorrect." }));
    const fields = await setup({ twoFactorOn: true });
    const code = within(fields.dialog).getByLabelText("Code");
    await fillIn(fields, ["wrong password", NEW, NEW]);
    await fill(fields.user, code, "123456");

    await fields.user.click(fields.submit);

    await waitFor(() =>
      expect(fields.current).toHaveAccessibleDescription("Your current password is incorrect."),
    );
    expect(fields.current).toHaveFocus();
    expect(code).not.toBeInvalid();
    expect(code).toHaveAccessibleDescription(HINT);
  });

  it("asks for a code once the server does, when it was turned on elsewhere", async () => {
    api.on(
      "POST",
      "/auth/change-password",
      json(400, { detail: "Two-factor code required." }),
      MESSAGE,
    );
    const fields = await setup();
    await fillIn(fields);

    await fields.user.click(fields.submit);

    const code = await within(fields.dialog).findByLabelText("Code");
    await waitFor(() => expect(code).toHaveFocus());
    await fill(fields.user, code, "123456");
    await fields.user.click(fields.submit);
    await waitFor(() => expect(screen.getByText(CHANGED)).toBeInTheDocument());
    expect(changeRequests().map((call) => call.body)).toEqual([
      { current_password: CURRENT, new_password: NEW },
      { current_password: CURRENT, new_password: NEW, code: "123456" },
    ]);
  });
});
