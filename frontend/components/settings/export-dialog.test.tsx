import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ZIP_BYTES, api, deferred, json, networkError, zip } from "@/test/api";
import { authState } from "@/test/render";
import { TWO_FACTOR_ON, fakeDownloads, renderSettings } from "@/test/settings";
import { fill } from "@/test/user";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const PASSWORD = "my password 123";
const FILENAME = "hopsnop-export-test_viewer-2026-10-19.zip";

let files: ReturnType<typeof fakeDownloads>;

beforeEach(() => {
  files = fakeDownloads();
});

afterEach(() => {
  files.restore();
});

async function setup({ twoFactorOn = false } = {}) {
  const { user } = await renderSettings({ account: twoFactorOn ? TWO_FACTOR_ON : undefined });
  await user.click(screen.getByRole("button", { name: "Download your data" }));
  const dialog = screen.getByRole("dialog", { name: "Download your data" });
  return {
    user,
    dialog,
    password: within(dialog).getByLabelText("Password"),
    submit: within(dialog).getByRole("button", { name: "Download" }),
  };
}

const exportRequests = () => api.calls("POST", "/users/me/export");

describe("ExportDialog", () => {
  it("says what is in the file and what isn't", async () => {
    const { dialog } = await setup();

    expect(within(dialog).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Your account details, including your email address and your profile picture",
      "Your posts and replies",
      "Your likes and reposts",
      "The accounts you follow and the accounts that follow you",
      "Your stories and their pictures, with how many people viewed each, and the stories you viewed",
      "When you signed in, and when verification and password reset emails were requested",
    ]);
    expect(dialog).toHaveTextContent(
      "It doesn't include your password, anything that would let someone sign in as you, or posts you've deleted.",
    );
  });

  it("asks for the password first, and Cancel sends nothing", async () => {
    const { user, dialog, password } = await setup();
    expect(password).toHaveFocus();

    await fill(user, password, PASSWORD);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const opener = screen.getByRole("button", { name: "Download your data" });
    expect(opener).toHaveFocus();
    expect(exportRequests()).toEqual([]);

    await user.click(opener);
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });

  it("refuses to send without a password", async () => {
    const { user, password, submit } = await setup();

    await user.click(submit);

    expect(password).toHaveAccessibleDescription("Enter your password.");
    expect(password).toHaveFocus();
    expect(exportRequests()).toEqual([]);
  });

  it("hands the browser the file exactly as sent, under the server's name", async () => {
    api.on("POST", "/users/me/export", zip(FILENAME));
    const { user, password, submit } = await setup();
    await fill(user, password, PASSWORD);

    await user.click(submit);

    expect(await screen.findByText(`Your download has started: ${FILENAME}`)).toHaveAttribute(
      "role",
      "status",
    );
    expect(exportRequests().map((call) => call.body)).toEqual([{ password: PASSWORD }]);
    expect(files.downloads).toEqual([{ name: FILENAME, href: "blob:http://localhost/file" }]);
    expect(new Uint8Array(await files.blob().arrayBuffer())).toEqual(ZIP_BYTES);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download your data" })).toHaveFocus();
  });

  it("lets go of the file's object URL once the browser has had time to take it", async () => {
    api.on("POST", "/users/me/export", zip(FILENAME));
    const { user, password } = await setup();
    await fill(user, password, PASSWORD);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    fireEvent.submit(password.closest("form")!);
    await act(() => new Promise((resolve) => setImmediate(resolve)));
    expect(files.downloads).toHaveLength(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:http://localhost/file");
  });

  it("shows a wrong password on the field, and saves nothing", async () => {
    api.on("POST", "/users/me/export", json(400, { detail: "Current password is incorrect." }));
    const { user, password, submit } = await setup();
    await fill(user, password, "wrong password");

    await user.click(submit);

    await waitFor(() => expect(password).toHaveAccessibleDescription("Your password is incorrect."));
    expect(password).toHaveFocus();
    expect(files.downloads).toEqual([]);
  });

  it("shows the backend's refusal of the password on the field", async () => {
    api.on(
      "POST",
      "/users/me/export",
      json(422, { detail: [{ loc: ["body", "password"], msg: "Field required", type: "missing" }] }),
    );
    const { user, password, submit } = await setup();
    await fill(user, password, PASSWORD);

    await user.click(submit);

    await waitFor(() => expect(password).toHaveAccessibleDescription("Field required"));
  });

  it.each([
    ["a server error", json(503, { detail: "Unavailable." }), "Something went wrong. Please try again."],
    ["a forbidden request", json(403, { detail: "Origin not allowed." }), "Something went wrong. Please try again."],
    ["no connection", networkError(), "Couldn't reach Hopsnop. Check your connection and try again."],
    ["something that isn't a ZIP", json(200, {}), "Something went wrong. Please try again."],
    [
      "the export limit",
      json(429, { detail: "Too many requests. Try again later." }, { "Retry-After": "900" }),
      "Too many attempts. Please wait about 15 minutes before trying again.",
    ],
  ])("explains %s, and saves nothing", async (_, reply, message) => {
    api.on("POST", "/users/me/export", reply);
    const { user, dialog, password, submit } = await setup();
    await fill(user, password, PASSWORD);

    await user.click(submit);

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(message);
    expect(password).toHaveValue(PASSWORD);
    expect(files.downloads).toEqual([]);
  });

  it("sends one request, and can't be closed, while it is on its way", async () => {
    const answer = deferred();
    api.on("POST", "/users/me/export", answer.reply);
    const { user, dialog, password } = await setup();
    await fill(user, password, PASSWORD);
    const form = password.closest("form")!;

    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(exportRequests()).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Preparing download…" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();

    await act(() => answer.respond(zip(FILENAME)));
    await screen.findByText(`Your download has started: ${FILENAME}`);
    expect(files.downloads).toHaveLength(1);
  });

  it("lets go of the user when the session has ended", async () => {
    api.on("POST", "/users/me/export", json(401, { detail: "Not authenticated." }));
    const { user, password, submit } = await setup();
    await fill(user, password, PASSWORD);

    await user.click(submit);

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
    expect(files.downloads).toEqual([]);
  });
});

describe("ExportDialog with two-factor login", () => {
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
    expect(exportRequests()).toEqual([]);
  });

  it("sends the code as typed, a recovery code as well", async () => {
    api.on("POST", "/users/me/export", zip(FILENAME));
    const { user, dialog, password, submit } = await setup({ twoFactorOn: true });
    await fill(user, password, PASSWORD);
    await fill(user, within(dialog).getByLabelText("Code"), "abcd-efgh-jkmn-pqrs");

    await user.click(submit);

    await waitFor(() => expect(files.downloads).toHaveLength(1));
    expect(exportRequests().map((call) => call.body)).toEqual([
      { password: PASSWORD, code: "abcd-efgh-jkmn-pqrs" },
    ]);
  });

  it("shows a refused code on the code field", async () => {
    api.on("POST", "/users/me/export", json(400, { detail: "Invalid code." }));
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
    expect(files.downloads).toEqual([]);
  });

  it("shows a wrong password on the password field, not the code field", async () => {
    api.on("POST", "/users/me/export", json(400, { detail: "Current password is incorrect." }));
    const { user, dialog, password, submit } = await setup({ twoFactorOn: true });
    const code = within(dialog).getByLabelText("Code");
    await fill(user, password, "wrong password");
    await fill(user, code, "123456");

    await user.click(submit);

    await waitFor(() => expect(password).toHaveAccessibleDescription("Your password is incorrect."));
    expect(password).toHaveFocus();
    expect(code).not.toBeInvalid();
    expect(code).toHaveAccessibleDescription(HINT);
  });

  it("asks for a code once the server does, when it was turned on elsewhere", async () => {
    api.on(
      "POST",
      "/users/me/export",
      json(400, { detail: "Two-factor code required." }),
      zip(FILENAME),
    );
    const { user, dialog, password, submit } = await setup();
    await fill(user, password, PASSWORD);

    await user.click(submit);

    const code = await within(dialog).findByLabelText("Code");
    await waitFor(() => expect(code).toHaveFocus());
    expect(code).toHaveAccessibleDescription(
      "Enter a code from your authenticator app or a recovery code.",
    );
    await fill(user, code, "123456");
    await user.click(submit);
    await waitFor(() => expect(files.downloads).toHaveLength(1));
    expect(exportRequests().map((call) => call.body)).toEqual([
      { password: PASSWORD },
      { password: PASSWORD, code: "123456" },
    ]);
  });
});
