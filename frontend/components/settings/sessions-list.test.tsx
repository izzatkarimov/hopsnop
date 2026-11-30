import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { formatFullDate } from "@/lib/format";
import { api, deferred, json, networkError, noContent } from "@/test/api";
import { authState } from "@/test/render";
import { another, current, other, renderSettings, session } from "@/test/settings";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

function list() {
  return screen.getByRole("region", { name: "Where you're logged in" });
}

function rows() {
  return within(list()).getAllByRole("listitem");
}

function logOutButton(n: number, of = other) {
  return screen.getByRole("button", {
    name: `Log out other session ${n}, signed in ${formatFullDate(of.created_at)}`,
  });
}

const listRequests = () => api.calls("GET", "/auth/sessions");

describe("SessionsList", () => {
  it("shows this browser first, with what the backend knows of each session", async () => {
    await renderSettings({ sessions: [[other, current, another]] });

    const [first, second, third] = rows();
    expect(first).toHaveTextContent("Signed in Oct 11, 2026 This browser Active now");
    expect(within(first).queryByRole("button")).not.toBeInTheDocument();
    expect(second).toHaveTextContent("Signed in Oct 12, 2026 Last active 2 hours ago");
    expect(third).toHaveTextContent("Signed in Oct 13, 2026");
    expect(within(list()).getAllByText("This browser")).toHaveLength(1);
    expect(document.body).not.toHaveTextContent(current.id);
    expect(list()).not.toHaveTextContent(/device|iphone|macbook|chrome|safari/i);
  });

  it("never says that another session is active now", async () => {
    const justUsed = session(2, { last_used_at: new Date().toISOString() });
    await renderSettings({ sessions: [[current, justUsed]] });

    const [, row] = rows();
    expect(row).toHaveTextContent("Last active in the last 5 minutes");
    expect(row).not.toHaveTextContent(/now/i);
  });

  it("shows a placeholder until the list is there", async () => {
    const answer = deferred();
    const page = renderSettings({ sessionsReplies: [answer.reply] });

    expect(await screen.findByText("Loading sessions…")).toBeInTheDocument();
    await act(() => answer.respond(json(200, [current])));
    await page;
    expect(rows()).toHaveLength(1);
    expect(list()).toHaveTextContent("You aren't logged in anywhere else.");
  });

  it("explains a failure to load, and loads again on request", async () => {
    const { user } = await renderSettings({
      sessionsReplies: [json(503, { detail: "Unavailable." }), json(200, [current])],
    });
    expect(within(list()).getByRole("alert")).toHaveTextContent("Couldn't load your sessions");

    await user.click(within(list()).getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(listRequests()).toHaveLength(2);
  });

  it("logs out one session, and loads the list again from the backend", async () => {
    api.on("DELETE", `/auth/sessions/${other.id}`, noContent());
    const { user } = await renderSettings({
      sessions: [
        [current, other, another],
        [current, another],
      ],
    });

    await user.click(logOutButton(1));

    expect(await screen.findByText("The session was logged out.")).toHaveAttribute("role", "status");
    await waitFor(() => expect(listRequests()).toHaveLength(2));
    expect(rows()).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Where you're logged in" })).toHaveFocus();
    expect(authState()).toBe("authenticated");
  });

  it("counts a session that had already ended as logged out", async () => {
    api.on("DELETE", `/auth/sessions/${other.id}`, json(404, { detail: "Session not found." }));
    const { user } = await renderSettings({ sessions: [[current, other], [current]] });

    await user.click(logOutButton(1));

    expect(await screen.findByText("That session had already ended.")).toBeInTheDocument();
    expect(rows()).toHaveLength(1);
  });

  it.each([
    ["a server error", json(500, { detail: "Internal server error." }), "Something went wrong. Please try again."],
    ["no connection", networkError(), "Couldn't reach Hopsnop. Check your connection and try again."],
  ])("explains %s, and keeps the session", async (_, reply, message) => {
    api.on("DELETE", `/auth/sessions/${other.id}`, reply);
    const { user } = await renderSettings({ sessions: [[current, other]] });

    await user.click(logOutButton(1));

    expect(await within(list()).findByRole("alert")).toHaveTextContent(message);
    expect(rows()).toHaveLength(2);
    expect(logOutButton(1)).toHaveFocus();
  });

  it("sends one request at a time", async () => {
    const answer = deferred();
    api.on("DELETE", `/auth/sessions/${other.id}`, answer.reply);
    await renderSettings({ sessions: [[current, other, another], [current, another]] });
    const button = logOutButton(1);

    act(() => {
      button.click();
      button.click();
    });

    expect(api.calls("DELETE")).toHaveLength(1);
    expect(logOutButton(2, another)).toBeDisabled();
    await act(() => answer.respond(noContent()));
    expect(await screen.findByText("The session was logged out.")).toBeInTheDocument();
  });

  it("logs out every other session after asking, and says how many", async () => {
    api.on("POST", "/auth/sessions/revoke-others", json(200, { revoked_count: 2 }));
    const { user } = await renderSettings({ sessions: [[current, other, another], [current]] });

    await user.click(screen.getByRole("button", { name: "Log out of all other sessions" }));
    expect(
      screen.getByRole("group", {
        name: "Log out of every other session? Each of them will have to log in again.",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(api.calls("POST")).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Log out others" }));

    expect(await screen.findByText("Logged out of 2 other sessions.")).toBeInTheDocument();
    expect(rows()).toHaveLength(1);
    await waitFor(() => expect(listRequests()).toHaveLength(2));
  });

  it("backs out of logging out the others on Escape", async () => {
    const { user } = await renderSettings({ sessions: [[current, other]] });

    await user.click(screen.getByRole("button", { name: "Log out of all other sessions" }));
    await user.keyboard("{Escape}");

    expect(screen.getByRole("button", { name: "Log out of all other sessions" })).toHaveFocus();
    expect(api.calls("POST")).toEqual([]);
  });

  it("explains a failure to log out the others, and keeps them", async () => {
    api.on("POST", "/auth/sessions/revoke-others", networkError());
    const { user } = await renderSettings({ sessions: [[current, other]] });

    await user.click(screen.getByRole("button", { name: "Log out of all other sessions" }));
    await user.click(screen.getByRole("button", { name: "Log out others" }));

    expect(await within(list()).findByRole("alert")).toHaveTextContent("Couldn't reach Hopsnop.");
    expect(rows()).toHaveLength(2);
  });

  it.each([
    ["the list", async () => {}],
    [
      "one session",
      async (user: Awaited<ReturnType<typeof renderSettings>>["user"]) => user.click(logOutButton(1)),
    ],
    [
      "the others",
      async (user: Awaited<ReturnType<typeof renderSettings>>["user"]) => {
        await user.click(screen.getByRole("button", { name: "Log out of all other sessions" }));
        await user.click(screen.getByRole("button", { name: "Log out others" }));
      },
    ],
  ])("lets go of the user when the session ended before %s", async (what, act) => {
    const ended = json(401, { detail: "Not authenticated." });
    api.on("DELETE", `/auth/sessions/${other.id}`, ended);
    api.on("POST", "/auth/sessions/revoke-others", ended);
    const { user } = await renderSettings({
      sessionsReplies: [what === "the list" ? ended : json(200, [current, other])],
    });

    await act(user);

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
  });
});
