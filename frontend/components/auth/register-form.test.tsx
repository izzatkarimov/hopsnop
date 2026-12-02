import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { api, deferred, json } from "@/test/api";
import { TOO_EASY_TO_GUESS, passwordTooEasy } from "@/test/fixtures";
import { fill } from "@/test/user";
import { RegisterForm } from "./register-form";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const ACCEPTED = json(202, {
  message: "If that email address can be used for a new account, a verification email has been sent.",
});

const VALID = {
  displayName: "  Test Viewer ",
  username: " test_viewer ",
  email: " test_viewer@example.com ",
  password: " a long password ",
};

function setup() {
  // Registering needs no session, so no AuthProvider either.
  render(<RegisterForm />);
  return {
    user: userEvent.setup(),
    displayName: screen.getByLabelText("Display name"),
    username: screen.getByLabelText("Username"),
    email: screen.getByLabelText("Email"),
    password: screen.getByLabelText("Password"),
    submit: screen.getByRole("button", { name: "Create account" }),
  };
}

type Fields = ReturnType<typeof setup>;

async function fillForm(fields: Fields, values: Partial<typeof VALID> = {}) {
  const all = { ...VALID, ...values };
  for (const name of ["displayName", "username", "email", "password"] as const) {
    if (all[name]) await fill(fields.user, fields[name], all[name]);
  }
}

const registerRequests = () => api.calls("POST", "/auth/register");

describe("RegisterForm", () => {
  it("links to the privacy notice and asks for no consent, as the account is a contract", () => {
    setup();

    expect(screen.getByRole("link", { name: "Read our privacy notice" })).toHaveAttribute("href", "/privacy");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("checks every field before sending anything", async () => {
    const fields = setup();

    await fields.user.click(fields.submit);

    expect(fields.displayName).toHaveAccessibleDescription("Enter a display name.");
    expect(fields.username).toHaveAccessibleDescription("Choose a username.");
    expect(fields.email).toHaveAccessibleDescription("Enter your email address.");
    expect(fields.password).toHaveAccessibleDescription("Choose a password.");
    expect(fields.displayName).toHaveFocus();
    expect(registerRequests()).toEqual([]);
  });

  it("states the username and password rules next to their fields", () => {
    const { username, password } = setup();

    expect(username).toHaveAccessibleDescription("3 to 30 letters, numbers or underscores.");
    expect(password).toHaveAccessibleDescription(
      "At least 15 characters. Not a common password, your username or your email.",
    );
  });

  it.each([
    ["displayName", { displayName: "x".repeat(51) }, "Use at most 50 characters."],
    ["username", { username: "ab" }, "Use 3 to 30 letters, numbers or underscores."],
    ["username", { username: "no spaces" }, "Use 3 to 30 letters, numbers or underscores."],
    ["email", { email: "not-an-email" }, "Enter a valid email address."],
    ["password", { password: "too short" }, "Use at least 15 characters."],
  ] as const)("refuses an invalid %s before sending", async (field, values, message) => {
    const fields = setup();
    await fillForm(fields, values);

    await fields.user.click(fields.submit);

    expect(fields[field]).toHaveAccessibleDescription(message);
    expect(fields[field]).toHaveFocus();
    expect(registerRequests()).toEqual([]);
  });

  it("sends trimmed details and the password as typed, then moves on without saying anything about the address", async () => {
    api.on("POST", "/auth/register", ACCEPTED);
    const fields = setup();
    await fillForm(fields);

    await fields.user.click(fields.submit);

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/verify-email"));
    expect(registerRequests().map((call) => call.body)).toEqual([
      {
        display_name: "Test Viewer",
        username: "test_viewer",
        email: "test_viewer@example.com",
        password: " a long password ",
      },
    ]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fields.email).toHaveAccessibleDescription("");
  });

  it("shows a taken username on its field", async () => {
    api.on("POST", "/auth/register", json(409, { detail: "Username already in use." }));
    const fields = setup();
    await fillForm(fields);

    await fields.user.click(fields.submit);

    await waitFor(() => expect(fields.username).toHaveAccessibleDescription("That username is already taken."));
    expect(fields.username).toHaveFocus();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("puts the backend's own field errors on the fields", async () => {
    api.on(
      "POST",
      "/auth/register",
      json(422, {
        detail: [{ loc: ["body", "email"], msg: "Value error, That domain cannot receive email.", type: "value_error" }],
      }),
    );
    const fields = setup();
    await fillForm(fields);

    await fields.user.click(fields.submit);

    await waitFor(() =>
      expect(fields.email).toHaveAccessibleDescription("That domain cannot receive email."),
    );
  });

  it("shows the backend's refusal of a too easy password on that field, and keeps it", async () => {
    api.on("POST", "/auth/register", passwordTooEasy("password"));
    const fields = setup();
    await fillForm(fields, { password: "test_viewer 2026 2026" });

    await fields.user.click(fields.submit);

    await waitFor(() => expect(fields.password).toHaveAccessibleDescription(TOO_EASY_TO_GUESS));
    expect(fields.password).toHaveFocus();
    expect(fields.password).toHaveValue("test_viewer 2026 2026");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each([
    ["another conflict", json(409, { detail: "Something else." }), "That username is already taken."],
    ["a rejection without a field", json(422, { detail: [] }), "Some details were not accepted. Check them and try again."],
    ["a server error", json(500, { detail: "Internal server error." }), "Something went wrong. Please try again."],
    [
      "too many registrations",
      json(429, { detail: "Too many requests. Try again later." }, { "Retry-After": "900" }),
      "Too many attempts. Please wait about 15 minutes before trying again.",
    ],
  ])("explains %s for the whole form", async (_, reply, message) => {
    api.on("POST", "/auth/register", reply);
    const fields = setup();
    await fillForm(fields);

    await fields.user.click(fields.submit);

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(router.push).not.toHaveBeenCalled();
    expect(fields.submit).toBeEnabled();
  });

  it("sends one request while the account is being created", async () => {
    const answer = deferred();
    api.on("POST", "/auth/register", answer.reply);
    const fields = setup();
    await fillForm(fields);

    await fields.user.click(fields.submit);
    fireEvent.submit(fields.submit.closest("form")!);

    expect(registerRequests()).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Creating account…" })).toBeDisabled();

    await act(() => answer.respond(ACCEPTED));
    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
    expect(registerRequests()).toHaveLength(1);
  });
});

function submitTwiceAtOnce(form: HTMLFormElement) {
  act(() => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

describe("RegisterForm: one registration at a time", () => {
  it("sends one request when the form is sent twice in the same moment", async () => {
    const answer = deferred();
    api.on("POST", "/auth/register", answer.reply);
    const fields = setup();
    await fillForm(fields);

    submitTwiceAtOnce(fields.submit.closest("form")!);

    expect(registerRequests()).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Creating account…" })).toBeDisabled();

    await act(() => answer.respond(ACCEPTED));
    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
    expect(registerRequests()).toHaveLength(1);
  });

  it("lets the user try again after a failed registration", async () => {
    api.on("POST", "/auth/register", json(500, { detail: "Internal server error." }), ACCEPTED);
    const fields = setup();
    await fillForm(fields);

    await fields.user.click(fields.submit);
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
    await fields.user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/verify-email"));
    expect(registerRequests()).toHaveLength(2);
  });

  it("sends the registration once a refused field is corrected", async () => {
    api.on("POST", "/auth/register", ACCEPTED);
    const fields = setup();
    await fillForm(fields, { password: "too short" });

    await fields.user.click(fields.submit);
    expect(fields.password).toHaveAccessibleDescription("Use at least 15 characters.");
    await fields.user.type(fields.password, " and longer now");
    await fields.user.click(fields.submit);

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/verify-email"));
    expect(registerRequests()).toHaveLength(1);
  });
});

describe("RegisterForm: the form", () => {
  it("shows the password on request, to check what was typed", async () => {
    const { user, password } = setup();

    await user.type(password, "a long password");
    await user.click(screen.getByRole("button", { name: "Show password" }));

    expect(password).toHaveAttribute("type", "text");
    expect(password).toHaveValue("a long password");
  });

  it("shows the @ before the username without making it part of the name or the value", async () => {
    const { user, username } = setup();

    await user.type(username, "test_viewer");

    expect(username).toHaveAccessibleName("Username");
    expect(username).toHaveValue("test_viewer");
    expect(screen.getByText("@")).toHaveAttribute("aria-hidden", "true");
  });

  it("leads to the login page for people with an account", () => {
    setup();

    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");
  });
});
