import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MyProfileResponse } from "@/lib/profiles";
import { api, deferred, json, networkError } from "@/test/api";
import { RECOVERY_CODES, TWO_FACTOR_SETUP, myProfile } from "@/test/fixtures";
import { authState } from "@/test/render";
import { TWO_FACTOR_ON, current, other, renderSettings } from "@/test/settings";
import { fill } from "@/test/user";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const PASSWORD = "my password 123";
const GROUPED_SECRET = "JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP";
const SESSIONS_ENDED = "Your other sessions have been logged out.";
const OUT_OF_DATE =
  "Two-factor login was changed elsewhere, so nothing was done here. What's shown is now up to date.";

type User = Awaited<ReturnType<typeof renderSettings>>["user"];

async function setup(account: Partial<MyProfileResponse> = {}) {
  return renderSettings({ account, sessions: [[current, other], [current]] });
}

function row() {
  return screen.getByRole("button", { name: /^Two-factor login/ });
}

function dialog(name: string) {
  return screen.getByRole("dialog", { name });
}

const requests = (path: string) => api.calls("POST", `/auth/two-factor/${path}`);

async function expectSessionsLoadedAgain() {
  expect(await screen.findByText("You aren't logged in anywhere else.")).toBeInTheDocument();
  expect(api.calls("GET", "/auth/sessions")).toHaveLength(2);
}

function expectNoSecrets() {
  expect(document.body.innerHTML).not.toContain("JBSW");
  for (const code of RECOVERY_CODES) expect(document.body.innerHTML).not.toContain(code);
  expect(document.body.innerHTML).not.toContain(PASSWORD);
}

describe("The two-factor row", () => {
  it("shows that it's off", async () => {
    await setup();

    expect(row()).toHaveTextContent("Two-factor login Off");
    expect(row()).not.toHaveTextContent(/recovery code/);
  });

  it.each([
    [7, "Authenticator app · 7 recovery codes left"],
    [1, "Authenticator app · 1 recovery code left"],
  ])("shows that it's on, with %i codes left", async (left, text) => {
    await setup({ ...TWO_FACTOR_ON, recovery_codes_left: left });

    expect(row()).toHaveTextContent("Two-factor login On");
    expect(row()).toHaveTextContent(text);
  });

  it.each([
    [3, "You have only 3 recovery codes left."],
    [1, "You have only 1 recovery code left."],
    [0, "You have no recovery codes left."],
  ])("warns, in words, on the page and in the dialog, when %i codes are left", async (left, words) => {
    const { user } = await setup({ ...TWO_FACTOR_ON, recovery_codes_left: left });

    const warning = screen.getByText(new RegExp(words));
    expect(warning).toHaveTextContent(
      "Warning: " + words + " Replace them, so that you can still log in if you lose your phone.",
    );

    await user.click(row());
    expect(within(dialog("Two-factor login")).getByText(new RegExp(words))).toBeInTheDocument();
  });

  it("doesn't warn with 4 codes left", async () => {
    const { user } = await setup({ ...TWO_FACTOR_ON, recovery_codes_left: 4 });
    await user.click(row());

    expect(screen.queryByText(/Replace them, so that/)).not.toBeInTheDocument();
  });
});

async function openSetup(user: User) {
  await user.click(row());
  const open = dialog("Two-factor login");
  expect(within(open).getByLabelText("Password")).toHaveFocus();
  return open;
}

async function reachScan(user: User) {
  const open = await openSetup(user);
  await fill(user, within(open).getByLabelText("Password"), PASSWORD);
  await user.click(within(open).getByRole("button", { name: "Continue" }));
  await screen.findByRole("heading", { name: "Scan this QR code" });
  return {
    open,
    code: screen.getByLabelText("6-digit code from the app"),
    turnOn: screen.getByRole("button", { name: "Turn on" }),
  };
}

describe("Turning two-factor login on", () => {
  it("takes three steps: the password, the app, the recovery codes", async () => {
    api.on("POST", "/auth/two-factor/start", json(200, TWO_FACTOR_SETUP));
    api.on("POST", "/auth/two-factor/confirm", json(200, { recovery_codes: RECOVERY_CODES }));
    const { user } = await setup();
    const first = await openSetup(user);
    expect(first).toHaveTextContent("Step 1 of 3");
    await user.keyboard("{Escape}");

    const { open, code, turnOn } = await reachScan(user);

    expect(open).toHaveTextContent("Step 2 of 3");
    expect(screen.getByRole("heading", { name: "Scan this QR code" })).toHaveFocus();
    expect(requests("start").map((call) => call.body)).toEqual([{ password: PASSWORD }]);
    const qr = screen.getByRole("img", { name: /^QR code for your authenticator app\./ });
    expect(qr.tagName.toLowerCase()).toBe("svg");
    expect(screen.getByText(GROUPED_SECRET)).toHaveAttribute("translate", "no");
    expect(open.innerHTML).not.toContain(PASSWORD);

    await user.click(screen.getByRole("button", { name: "Copy key" }));
    expect(await navigator.clipboard.readText()).toBe(TWO_FACTOR_SETUP.secret);

    await user.click(code);
    await user.paste("123 456");
    await user.click(turnOn);

    const codes = await screen.findByRole("dialog", { name: "Recovery codes" });
    expect(codes).toHaveTextContent("Step 3 of 3");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    // The password was kept for confirm, which needs it again.
    expect(requests("confirm").map((call) => call.body)).toEqual([{ password: PASSWORD, code: "123456" }]);
    expect(document.body.innerHTML).not.toContain("JBSW");
    expect(document.body.innerHTML).not.toContain(PASSWORD);

    await user.click(screen.getByRole("checkbox", { name: "I saved these codes somewhere safe" }));
    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(row()).toHaveFocus();
    expect(row()).toHaveTextContent("Two-factor login On Authenticator app · 10 recovery codes left");
    expect(screen.getByText(`Two-factor login is on. ${SESSIONS_ENDED}`)).toHaveAttribute("role", "status");
    expectNoSecrets();
    await expectSessionsLoadedAgain();
    expect(api.calls("GET", "/users/me")).toHaveLength(1);
  });

  it("asks for the password before anything is sent", async () => {
    const { user } = await setup();
    const open = await openSetup(user);

    await user.click(within(open).getByRole("button", { name: "Continue" }));

    const password = within(open).getByLabelText("Password");
    expect(password).toHaveAccessibleDescription("Enter your password.");
    expect(password).toHaveFocus();
    expect(requests("start")).toEqual([]);
  });

  it("shows a wrong password on the field and stays on the first step", async () => {
    api.on("POST", "/auth/two-factor/start", json(400, { detail: "Current password is incorrect." }));
    const { user } = await setup();
    const open = await openSetup(user);
    const password = within(open).getByLabelText("Password");
    await fill(user, password, "wrong password");

    await user.click(within(open).getByRole("button", { name: "Continue" }));

    await waitFor(() => expect(password).toHaveAccessibleDescription("Your password is incorrect."));
    expect(password).toHaveFocus();
    expect(password).toHaveValue("wrong password");
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it.each([
    ["a forbidden request", json(403, { detail: "Origin not allowed." }), "Something went wrong. Please try again."],
    ["a server error", json(500, { detail: "Internal server error." }), "Something went wrong. Please try again."],
    ["no connection", networkError(), "Couldn't reach Hopsnop. Check your connection and try again."],
    [
      "a rate limit",
      json(429, { detail: "Too many requests. Try again later." }, { "Retry-After": "120" }),
      "Too many attempts. Please wait about 2 minutes before trying again.",
    ],
  ])("explains %s on both steps, and keeps the step", async (_, reply, message) => {
    api.on("POST", "/auth/two-factor/start", reply, json(200, TWO_FACTOR_SETUP));
    api.on("POST", "/auth/two-factor/confirm", reply);
    const { user } = await setup();
    const open = await openSetup(user);
    await fill(user, within(open).getByLabelText("Password"), PASSWORD);

    await user.click(within(open).getByRole("button", { name: "Continue" }));
    expect(await within(open).findByRole("alert")).toHaveTextContent(message);

    await user.click(within(open).getByRole("button", { name: "Continue" }));
    const code = await screen.findByLabelText("6-digit code from the app");
    await fill(user, code, "123456");
    await user.click(screen.getByRole("button", { name: "Turn on" }));

    expect(await within(open).findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("img", { name: /^QR code/ })).toBeInTheDocument();
    expect(code).toHaveValue("123456");
  });

  it("stays on the QR code after a wrong code, and takes the right one", async () => {
    api.on("POST", "/auth/two-factor/start", json(200, TWO_FACTOR_SETUP));
    api.on(
      "POST",
      "/auth/two-factor/confirm",
      json(400, { detail: "Invalid code." }),
      json(200, { recovery_codes: RECOVERY_CODES }),
    );
    const { user } = await setup();
    const { code, turnOn } = await reachScan(user);
    await fill(user, code, "111111");

    await user.click(turnOn);

    await waitFor(() =>
      expect(code).toHaveAccessibleDescription("That code didn't work. Enter the newest code from the app."),
    );
    expect(code).toHaveFocus();
    expect(screen.getByRole("img", { name: /^QR code/ })).toBeInTheDocument();

    await user.clear(code);
    await fill(user, code, "222222");
    await user.click(turnOn);

    expect(await screen.findByRole("dialog", { name: "Recovery codes" })).toBeInTheDocument();
    expect(requests("confirm").map((call) => call.body)).toEqual([
      { password: PASSWORD, code: "111111" },
      { password: PASSWORD, code: "222222" },
    ]);
  });

  it.each([
    ["", "Enter the code from your authenticator app."],
    ["12345", "Enter the 6 digits your authenticator app shows."],
  ])("sends nothing for the code %j", async (typed, message) => {
    api.on("POST", "/auth/two-factor/start", json(200, TWO_FACTOR_SETUP));
    const { user } = await setup();
    const { code, turnOn } = await reachScan(user);
    if (typed) await fill(user, code, typed);

    await user.click(turnOn);

    expect(code).toHaveAccessibleDescription(message);
    expect(code).toHaveFocus();
    expect(requests("confirm")).toEqual([]);
  });

  it("starts again, without the old key, when the setup has expired", async () => {
    api.on("POST", "/auth/two-factor/start", json(200, TWO_FACTOR_SETUP));
    api.on("POST", "/auth/two-factor/confirm", json(400, { detail: "No two-factor setup is pending." }));
    const { user } = await setup();
    const { open, code, turnOn } = await reachScan(user);
    await fill(user, code, "123456");

    await user.click(turnOn);

    expect(await within(open).findByRole("alert")).toHaveTextContent(
      "The setup expired. Enter your password to start again.",
    );
    const password = within(open).getByLabelText("Password");
    expect(password).toHaveValue("");
    expect(password).toHaveFocus();
    expect(open).toHaveTextContent("Step 1 of 3");
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expectNoSecrets();
  });

  it("asks for the password again when it was changed meanwhile", async () => {
    api.on("POST", "/auth/two-factor/start", json(200, TWO_FACTOR_SETUP));
    api.on("POST", "/auth/two-factor/confirm", json(400, { detail: "Current password is incorrect." }));
    const { user } = await setup();
    const { open, code, turnOn } = await reachScan(user);
    await fill(user, code, "123456");

    await user.click(turnOn);

    await waitFor(() =>
      expect(within(open).getByLabelText("Password")).toHaveAccessibleDescription(
        "Your password is incorrect.",
      ),
    );
    expectNoSecrets();
  });

  it.each(["start", "confirm"])("shows how things stand when %s finds it on already", async (step) => {
    api.on(
      "POST",
      "/auth/two-factor/start",
      step === "start"
        ? json(409, { detail: "Two-factor login is already on." })
        : json(200, TWO_FACTOR_SETUP),
    );
    api.on("POST", "/auth/two-factor/confirm", json(409, { detail: "Two-factor login is already on." }));
    const { user } = await renderSettings({
      accountReplies: [json(200, myProfile()), json(200, myProfile(TWO_FACTOR_ON))],
    });
    if (step === "start") {
      const open = await openSetup(user);
      await fill(user, within(open).getByLabelText("Password"), PASSWORD);
      await user.click(within(open).getByRole("button", { name: "Continue" }));
    } else {
      const { code, turnOn } = await reachScan(user);
      await fill(user, code, "123456");
      await user.click(turnOn);
    }

    expect(await screen.findByText(OUT_OF_DATE)).toBeInTheDocument();
    await waitFor(() => expect(row()).toHaveTextContent("Two-factor login On"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expectNoSecrets();
  });

  it.each([
    [
      "Cancel",
      async (user: User) =>
        user.click(within(dialog("Two-factor login")).getAllByRole("button", { name: "Cancel" })[0]),
    ],
    ["Escape", async (user: User) => user.keyboard("{Escape}")],
  ])("drops the key and the password on %s, and starts afresh next time", async (_, leave) => {
    api.on("POST", "/auth/two-factor/start", json(200, TWO_FACTOR_SETUP));
    const { user } = await setup();
    const { code } = await reachScan(user);
    await fill(user, code, "123456");

    await leave(user);

    expect(row()).toHaveFocus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expectNoSecrets();
    expect(requests("confirm")).toEqual([]);

    const open = await openSetup(user);
    expect(within(open).getByLabelText("Password")).toHaveValue("");
  });

  it.each(["start", "confirm"])("lets go of the user when %s finds the session ended", async (step) => {
    const ended = json(401, { detail: "Not authenticated." });
    api.on("POST", "/auth/two-factor/start", step === "start" ? ended : json(200, TWO_FACTOR_SETUP));
    api.on("POST", "/auth/two-factor/confirm", ended);
    const { user } = await setup();
    if (step === "start") {
      const open = await openSetup(user);
      await fill(user, within(open).getByLabelText("Password"), PASSWORD);
      await user.click(within(open).getByRole("button", { name: "Continue" }));
    } else {
      const { code, turnOn } = await reachScan(user);
      await fill(user, code, "123456");
      await user.click(turnOn);
    }

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
  });

  it("sends one confirmation at a time, and can't be closed meanwhile", async () => {
    const answer = deferred();
    api.on("POST", "/auth/two-factor/start", json(200, TWO_FACTOR_SETUP));
    api.on("POST", "/auth/two-factor/confirm", answer.reply);
    const { user } = await setup();
    const { open, code, turnOn } = await reachScan(user);
    await fill(user, code, "123456");

    await user.click(turnOn);
    fireEvent.submit(code.closest("form")!);

    expect(requests("confirm")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Turning on…" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(open).toBeInTheDocument();

    await act(() => answer.respond(json(200, { recovery_codes: RECOVERY_CODES })));
    expect(await screen.findByRole("dialog", { name: "Recovery codes" })).toBeInTheDocument();
    expect(requests("confirm")).toHaveLength(1);
  });

  it("asks before the new codes are lost", async () => {
    api.on("POST", "/auth/two-factor/start", json(200, TWO_FACTOR_SETUP));
    api.on("POST", "/auth/two-factor/confirm", json(200, { recovery_codes: RECOVERY_CODES }));
    const { user } = await setup();
    const { code, turnOn } = await reachScan(user);
    await fill(user, code, "123456");
    await user.click(turnOn);
    await screen.findByRole("dialog", { name: "Recovery codes" });

    await user.keyboard("{Escape}");
    expect(screen.getByRole("group", { name: "Close without saving your codes?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close anyway" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expectNoSecrets();
  });
});

async function openManage(user: User, action: "Replace recovery codes" | "Turn off two-factor login") {
  await user.click(row());
  await user.click(
    within(dialog("Two-factor login")).getByRole("button", { name: new RegExp(`^${action}`) }),
  );
  const open = dialog(action);
  const password = within(open).getByLabelText("Password");
  expect(password).toHaveFocus();
  return { open, password };
}

async function openReplace(user: User) {
  const { open, password } = await openManage(user, "Replace recovery codes");
  return {
    open,
    password,
    code: within(open).getByLabelText("Code from your authenticator app"),
    submit: within(open).getByRole("button", { name: "Replace codes" }),
  };
}

async function openDisable(user: User) {
  const { open, password } = await openManage(user, "Turn off two-factor login");
  return {
    open,
    password,
    code: within(open).getByLabelText("Code"),
    understood: within(open).getByRole("checkbox", {
      name: "I understand that logging in will need only my password.",
    }),
    submit: within(open).getByRole("button", { name: "Turn off two-factor login" }),
  };
}

describe("Managing two-factor login", () => {
  it("goes back one layer at a time, with focus where it was, and forgets what was typed", async () => {
    const { user } = await setup(TWO_FACTOR_ON);
    const { password, code } = await openReplace(user);
    await fill(user, password, PASSWORD);
    await fill(user, code, "123456");

    await user.keyboard("{Escape}");
    const menu = dialog("Two-factor login");
    const replace = within(menu).getByRole("button", { name: /^Replace recovery codes/ });
    expect(replace).toHaveFocus();

    await user.click(replace);
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(screen.getByLabelText("Code from your authenticator app")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(row()).toHaveFocus();
  });

  it("can't be closed while it is being sent, and sends once", async () => {
    const answer = deferred();
    api.on("POST", "/auth/two-factor/disable", answer.reply);
    const { user } = await setup(TWO_FACTOR_ON);
    const { open, password, code, understood } = await openDisable(user);
    await fill(user, password, PASSWORD);
    await fill(user, code, "123456");
    await user.click(understood);
    const form = password.closest("form")!;

    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(requests("disable")).toHaveLength(1);
    await user.keyboard("{Escape}");
    expect(open).toHaveAccessibleName("Turn off two-factor login");
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();

    await act(() => answer.respond(json(200, { message: "Two-factor login is off." })));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("Replacing recovery codes", () => {
  it("shows the new codes once, ends other sessions, and clears the warning", async () => {
    api.on("POST", "/auth/two-factor/recovery-codes", json(200, { recovery_codes: RECOVERY_CODES }));
    const { user } = await setup({ ...TWO_FACTOR_ON, recovery_codes_left: 2 });
    const { password, code, submit } = await openReplace(user);
    expect(code).toHaveAttribute("inputmode", "numeric");

    await fill(user, password, PASSWORD);
    await fill(user, code, "123456");
    await user.click(submit);

    const codes = await screen.findByRole("dialog", { name: "Recovery codes" });
    expect(requests("recovery-codes").map((call) => call.body)).toEqual([
      { password: PASSWORD, code: "123456" },
    ]);
    expect(codes).toHaveTextContent("The old ones no longer work.");
    for (const recoveryCode of RECOVERY_CODES) expect(codes).toHaveTextContent(recoveryCode);

    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(
      screen.getByText(
        `Your recovery codes have been replaced, and the old ones no longer work. ${SESSIONS_ENDED}`,
      ),
    ).toBeInTheDocument();
    expect(row()).toHaveTextContent("10 recovery codes left");
    expect(row()).toHaveFocus();
    expect(screen.queryByText(/Replace them, so that/)).not.toBeInTheDocument();
    expectNoSecrets();
    await expectSessionsLoadedAgain();
  });

  it("takes only a code from the app, not a recovery code", async () => {
    const { user } = await setup(TWO_FACTOR_ON);
    const { password, code, submit } = await openReplace(user);
    await fill(user, password, PASSWORD);
    await user.click(code);
    await user.paste("ABCD-EFGH-JKMN-PQRS");

    await user.click(submit);

    expect(code).toHaveAccessibleDescription("Enter the code from your authenticator app.");
    expect(requests("recovery-codes")).toEqual([]);
  });

  it.each([
    ["a wrong password", { detail: "Current password is incorrect." }, "Password", "Your password is incorrect."],
    [
      "a wrong or reused code",
      { detail: "Invalid code." },
      "Code from your authenticator app",
      "That code didn't work. Check it and try again.",
    ],
  ])("shows %s on its field and keeps the form", async (_, body, label, message) => {
    api.on("POST", "/auth/two-factor/recovery-codes", json(400, body));
    const { user } = await setup(TWO_FACTOR_ON);
    const { open, password, code, submit } = await openReplace(user);
    await fill(user, password, PASSWORD);
    await fill(user, code, "123456");

    await user.click(submit);

    const field = within(open).getByLabelText(label);
    await waitFor(() => expect(field).toHaveAccessibleDescription(message));
    expect(field).toHaveFocus();
    expect(password).toHaveValue(PASSWORD);
    expect(api.calls("GET", "/auth/sessions")).toHaveLength(1);
  });

  it("shows how things stand when it was turned off elsewhere meanwhile", async () => {
    api.on("POST", "/auth/two-factor/recovery-codes", json(400, { detail: "Two-factor login is off." }));
    const { user } = await renderSettings({
      accountReplies: [json(200, myProfile(TWO_FACTOR_ON)), json(200, myProfile())],
    });
    const { password, code, submit } = await openReplace(user);
    await fill(user, password, PASSWORD);
    await fill(user, code, "123456");

    await user.click(submit);

    expect(await screen.findByText(OUT_OF_DATE)).toBeInTheDocument();
    await waitFor(() => expect(row()).toHaveTextContent("Two-factor login Off"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Turning two-factor login off", () => {
  it.each([
    ["a code from the app", "123456"],
    ["a recovery code, sent as typed", "abcd-efgh-jkmn-pqrs"],
  ])("turns it off with %s, and ends other sessions", async (_, typed) => {
    api.on("POST", "/auth/two-factor/disable", json(200, { message: "Two-factor login is off." }));
    const { user } = await setup(TWO_FACTOR_ON);
    const { password, code, understood, submit } = await openDisable(user);
    expect(code).not.toHaveAttribute("inputmode");
    expect(code).toHaveAccessibleDescription("From your authenticator app, or one of your recovery codes.");

    await fill(user, password, PASSWORD);
    await fill(user, code, typed);
    await user.click(understood);
    await user.click(submit);

    expect(await screen.findByText(`Two-factor login is off. ${SESSIONS_ENDED}`)).toBeInTheDocument();
    expect(requests("disable").map((call) => call.body)).toEqual([{ password: PASSWORD, code: typed }]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(row()).toHaveTextContent("Two-factor login Off");
    expect(row()).toHaveFocus();
    expect(row()).not.toHaveTextContent(/recovery codes? left/);
    await expectSessionsLoadedAgain();
  });

  it("asks for the confirmation before anything is sent", async () => {
    const { user } = await setup(TWO_FACTOR_ON);
    const { password, code, understood, submit } = await openDisable(user);
    await fill(user, password, PASSWORD);
    await fill(user, code, "123456");

    await user.click(submit);

    expect(understood).toHaveFocus();
    expect(understood).toHaveAccessibleDescription("Confirm that you want to turn off two-factor login.");
    expect(requests("disable")).toEqual([]);
  });

  it("shows a wrong code on its field and stays on", async () => {
    api.on("POST", "/auth/two-factor/disable", json(400, { detail: "Invalid code." }));
    const { user } = await setup(TWO_FACTOR_ON);
    const { password, code, understood, submit } = await openDisable(user);
    await fill(user, password, PASSWORD);
    await fill(user, code, "ABCD-EFGH-JKMN-PQRS");
    await user.click(understood);

    await user.click(submit);

    await waitFor(() =>
      expect(code).toHaveAccessibleDescription("That code didn't work. Check it and try again."),
    );
    expect(code).toHaveFocus();
    expect(code).toHaveValue("ABCD-EFGH-JKMN-PQRS");
  });

  it.each([
    ["a forbidden request", json(403, { detail: "Origin not allowed." }), "Something went wrong. Please try again."],
    ["a server error", json(500, { detail: "Internal server error." }), "Something went wrong. Please try again."],
    ["no connection", networkError(), "Couldn't reach Hopsnop. Check your connection and try again."],
    [
      "a rate limit",
      json(429, { detail: "Too many requests. Try again later." }, { "Retry-After": "30" }),
      "Too many attempts. Please wait 30 seconds before trying again.",
    ],
  ])("explains %s, and keeps what was typed", async (_, reply, message) => {
    api.on("POST", "/auth/two-factor/disable", reply);
    const { user } = await setup(TWO_FACTOR_ON);
    const { open, password, code, understood, submit } = await openDisable(user);
    await fill(user, password, PASSWORD);
    await fill(user, code, "123456");
    await user.click(understood);

    await user.click(submit);

    expect(await within(open).findByRole("alert")).toHaveTextContent(message);
    expect(code).toHaveValue("123456");
  });

  it("lets go of the user when the session has ended", async () => {
    api.on("POST", "/auth/two-factor/disable", json(401, { detail: "Not authenticated." }));
    const { user } = await setup(TWO_FACTOR_ON);
    const { password, code, understood, submit } = await openDisable(user);
    await fill(user, password, PASSWORD);
    await fill(user, code, "123456");
    await user.click(understood);

    await user.click(submit);

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
  });
});
