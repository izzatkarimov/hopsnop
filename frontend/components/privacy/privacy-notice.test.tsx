import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import facts from "@/content/privacy/facts.json";
import { BACKUP_SENTENCE, SECTIONS } from "@/content/privacy/notice";
import { PrivacyNotice } from "./privacy-notice";

function keptFor(what: string): string {
  const table = screen.getByRole("table", { name: "How long each kind of data is kept" });
  const row = within(table).getByRole("row", { name: new RegExp(`^${what}`) });
  return within(row).getByRole("cell").textContent ?? "";
}

describe("PrivacyNotice", () => {
  it("has every section, in order, under its own heading", () => {
    render(<PrivacyNotice />);

    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(
      SECTIONS.map((section) => section.title),
    );
    for (const section of SECTIONS) {
      expect(screen.getByRole("region", { name: section.title })).toBeInTheDocument();
    }
  });

  it("states the periods of facts.json, which the backend's test checks", () => {
    render(<PrivacyNotice />);
    const { settings, code, deployment } = facts;

    expect(keptFor("Sessions")).toContain(`at most ${settings.session_lifetime_days} days`);
    expect(keptFor("Sessions")).toContain(`deleted ${settings.ended_session_retention_days} days after`);
    expect(keptFor("Stories")).toBe(
      `Shown for ${code.story_lifetime_hours} hours, then deleted ${settings.expired_story_retention_hours} hours later.`,
    );
    expect(keptFor("An account whose email address is never verified")).toBe(
      `Deleted ${settings.unverified_account_retention_days} days after it was registered.`,
    );
    expect(keptFor("Email links")).toContain(`${settings.password_reset_token_lifetime_minutes} minutes`);
    expect(keptFor("Rate-limit counters")).toContain(`${settings.rate_limit_window_minutes} minutes`);
    expect(keptFor("Backups")).toBe(
      `Backups are deleted before they are ${deployment.backup_keep_days} days old, provided one runs every day.`,
    );
    expect(BACKUP_SENTENCE).toBe("Backups are deleted before they are 7 days old, provided one runs every day.");
    expect(screen.getByRole("region", { name: "How long it is kept" })).toHaveTextContent(
      "a deleted account included, stays in the backups until they are deleted",
    );
  });

  it("marks every placeholder still to be filled in", () => {
    const { container } = render(<PrivacyNotice />);

    expect(Array.from(container.querySelectorAll("mark"), (mark) => mark.textContent)).toEqual([
      "[CONTACT EMAIL]",
      "[RESEND TRANSFER TERMS]",
      "[HOSTING PROVIDER]",
      "[CONTACT EMAIL]",
      "[CONTACT EMAIL]",
    ]);
  });

  it("loads nothing from anywhere else, and links out only to the authority", () => {
    const { container } = render(<PrivacyNotice />);

    expect(container.querySelectorAll("img, script, iframe, link, style, video, audio, object")).toHaveLength(0);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["https://uodo.gov.pl"]);
  });

  it("says when it was last updated, as a machine-readable date too", () => {
    render(<PrivacyNotice />);

    const date = screen.getByText("2 December 2026");
    expect(date.tagName).toBe("TIME");
    expect(date).toHaveAttribute("datetime", "2026-12-02");
  });

  it("states the minimum age and that it isn't checked", () => {
    render(<PrivacyNotice />);

    expect(screen.getByRole("region", { name: "Age" })).toHaveTextContent(
      "Hopsnop is for people aged 16 or over. It doesn't check anyone's age.",
    );
  });
});
