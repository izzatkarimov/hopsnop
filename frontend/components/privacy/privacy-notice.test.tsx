import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

  it("names the contact, the host and Resend's transfer terms, with no placeholder left", () => {
    const { container } = render(<PrivacyNotice />);

    const who = screen.getByRole("region", { name: "Who is responsible" });
    expect(who).toHaveTextContent("Contact: izzatcodes@gmail.com. Write there about anything in this notice");
    expect(within(who).getByRole("link", { name: "izzatcodes@gmail.com" })).toHaveAttribute(
      "href",
      "mailto:izzatcodes@gmail.com",
    );
    const recipients = screen.getByRole("region", { name: "Who receives your data" });
    expect(recipients).toHaveTextContent(
      "Resend processes this email on servers in its EU region. Resend is a US company. Transfers to it are covered by the EU Standard Contractual Clauses in its Data Processing Addendum.",
    );
    expect(recipients).toHaveTextContent("Hetzner Online GmbH, which runs the server Hopsnop is on, in the EU.");
    expect(screen.getByRole("region", { name: "Your rights" })).toHaveTextContent(
      "Restriction (Art. 18) and objection (Art. 21): write to izzatcodes@gmail.com.",
    );
    expect(container.querySelectorAll("mark")).toHaveLength(0);
  });

  it("says there are no off-site copies while offsite_copies is off", () => {
    render(<PrivacyNotice />);

    expect(facts.deployment.offsite_copies).toBe(false);
    expect(screen.getByRole("region", { name: "How long it is kept" })).toHaveTextContent(
      "stays in the backups until they are deleted. There are no copies of the backups anywhere else.",
    );
    expect(screen.getByRole("region", { name: "Who receives your data" })).not.toHaveTextContent("encrypted copy");
  });

  it("loads nothing from anywhere else, and links only to the contact address and the authority", () => {
    const { container } = render(<PrivacyNotice />);

    expect(container.querySelectorAll("img, script, iframe, link, style, video, audio, object")).toHaveLength(0);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "mailto:izzatcodes@gmail.com",
      "mailto:izzatcodes@gmail.com",
      "mailto:izzatcodes@gmail.com",
      "https://uodo.gov.pl",
    ]);
  });

  it("says when it was last updated, as a machine-readable date too", () => {
    render(<PrivacyNotice />);

    const date = screen.getByText("16 December 2026");
    expect(date.tagName).toBe("TIME");
    expect(date).toHaveAttribute("datetime", "2026-12-16");
  });

  it("states the minimum age and that it isn't checked", () => {
    render(<PrivacyNotice />);

    expect(screen.getByRole("region", { name: "Age" })).toHaveTextContent(
      "Hopsnop is for people aged 16 or over. It doesn't check anyone's age.",
    );
  });
});

describe("PrivacyNotice once offsite_copies is on", () => {
  afterEach(() => {
    vi.doUnmock("@/content/privacy/facts.json");
    vi.resetModules();
  });

  async function renderWithOffsiteCopies() {
    vi.resetModules();
    vi.doMock("@/content/privacy/facts.json", () => ({
      default: { ...facts, deployment: { ...facts.deployment, offsite_copies: true } },
    }));
    const { PrivacyNotice: Notice } = await import("./privacy-notice");
    return render(<Notice />);
  }

  it("names the off-site provider as a recipient and says the copies go the same way", async () => {
    await renderWithOffsiteCopies();

    expect(screen.getByRole("region", { name: "Who receives your data" })).toHaveTextContent(
      "[OFF-SITE STORAGE PROVIDER], which stores an encrypted copy of the backups, in the EU. It doesn't have the key, so it can't read them.",
    );
    const retention = screen.getByRole("region", { name: "How long it is kept" });
    expect(retention).toHaveTextContent(
      "stays in the backups until they are deleted. An encrypted copy of each backup is also kept with [OFF-SITE STORAGE PROVIDER] in the EU, and deleted in the same way.",
    );
    expect(retention).not.toHaveTextContent("There are no copies");
  });

  it("marks the provider as a placeholder until it is filled in", async () => {
    const { container } = await renderWithOffsiteCopies();

    expect(Array.from(container.querySelectorAll("mark"), (mark) => mark.textContent)).toEqual([
      "[OFF-SITE STORAGE PROVIDER]",
      "[OFF-SITE STORAGE PROVIDER]",
    ]);
  });
});
